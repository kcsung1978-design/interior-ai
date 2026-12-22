export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { fileBase64, mimeType = 'image/jpeg', fileName = '', trades = [] } = body;
  if (!fileBase64) return res.status(400).json({ error: 'fileBase64 is required' });

  const tradeHint = Array.isArray(trades) && trades.length
    ? trades.map(t => `${t.code}: ${t.name}`).join(', ')
    : '100 철거, 200 창호, 300 목공/칸막이, 400 천정/경량, 500 기타';

  const prompt = `당신은 한국 건설·인테리어 현장 거래명세표(세금계산서·간이영수증·자재 출고전표 포함) 전문 OCR·정산 AI입니다.
첨부된 거래명세표 이미지 또는 PDF를 꼼꼼히 판독해 아래 순수 JSON 형식으로만 응답하세요.

판독 규칙:
1. 금액은 쉼표 없는 정수(원 단위)로 출력하세요. 부가세(VAT)가 별도 표기된 경우 공급가액(VAT 별도)을 기준으로 item.unitPrice, item.amount, supplyTotal을 기재하세요.
2. 품목별 수량(qty), 단위(unit: 장, 본, M, ㎡, 개, 조, 식, 대, 품 등), 단가(unitPrice), 금액(amount)을 빠짐없이 추출하세요.
3. 각 품목이 아래 현장 공종 목록 중 어디에 해당하는지 가장 적절한 tradeCode를 지정하세요:
   [${tradeHint}]
4. 날짜는 YYYY-MM-DD 형식으로 정규화하세요(연도가 없으면 올해 기준으로 추정).
5. 거래처명(vendor)은 공급자 상호를 기재하세요.

반드시 아래 JSON 형식만 출력하세요:
{
  "vendor": "공급자 상호명",
  "date": "YYYY-MM-DD",
  "supplyTotal": 공급가액 합계 정수,
  "vatTotal": 부가세 정수(없으면 0),
  "grandTotal": 합계금액 정수,
  "suggestedTradeCode": "가장 대표적인 공종 코드",
  "memo": "특이사항 한 줄 요약 (예: 현장 배송비 포함, 착한건축자재 1차 출고)",
  "items": [
    {
      "name": "품명",
      "spec": "규격 (없으면 빈 문자열)",
      "qty": 수량 숫자,
      "unit": "단위",
      "unitPrice": 단가 정수,
      "amount": 공급가액 정수,
      "tradeCode": "공종 코드"
    }
  ]
}`;

  const models = ['gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  let lastError = null;

  for (const model of models) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 26000);
      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: fileBase64 } }
                ]
              }
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          })
        }
      );
      clearTimeout(timer);

      if (!gRes.ok) {
        lastError = `HTTP ${gRes.status}: ${await gRes.text()}`;
        continue;
      }
      const gData = await gRes.json();
      const parts = gData?.candidates?.[0]?.content?.parts || [];
      const textPart = parts
        .filter(p => p && !p.thought && typeof p.text === 'string')
        .map(p => p.text)
        .join('\n')
        .trim();

      if (!textPart) {
        lastError = 'Empty model response';
        continue;
      }

      const jsonMatch = textPart.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        lastError = 'No JSON object in response';
        continue;
      }

      const parsed = JSON.parse(jsonMatch[0]);
      const items = Array.isArray(parsed.items)
        ? parsed.items.map(it => {
            const qty = Number(it.qty) || 1;
            const unitPrice = Math.round(Number(it.unitPrice) || 0);
            const amount = Math.round(Number(it.amount) || (qty * unitPrice));
            return {
              name: String(it.name || '자재 항목').trim(),
              spec: String(it.spec || '').trim(),
              qty,
              unit: String(it.unit || '식').trim(),
              unitPrice: unitPrice || (qty > 0 ? Math.round(amount / qty) : amount),
              amount,
              tradeCode: String(it.tradeCode || parsed.suggestedTradeCode || '').trim()
            };
          })
        : [];

      const calcSupply = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      const supplyTotal = Math.round(Number(parsed.supplyTotal) || calcSupply);
      const vatTotal = Math.round(Number(parsed.vatTotal) || 0);
      const grandTotal = Math.round(Number(parsed.grandTotal) || (supplyTotal + vatTotal));

      return res.status(200).json({
        ok: true,
        model,
        fileName,
        invoice: {
          vendor: String(parsed.vendor || '').trim(),
          date: String(parsed.date || new Date().toISOString().slice(0, 10)).trim(),
          supplyTotal,
          vatTotal,
          grandTotal,
          suggestedTradeCode: String(parsed.suggestedTradeCode || (items[0]?.tradeCode) || '').trim(),
          memo: String(parsed.memo || '').trim(),
          items
        }
      });
    } catch (err) {
      lastError = err?.message || String(err);
    }
  }

  return res.status(502).json({ error: '거래명세표 AI 분석에 실패했습니다. 잠시 후 다시 시도하거나 직접 입력해 주세요.', detail: lastError });
}
