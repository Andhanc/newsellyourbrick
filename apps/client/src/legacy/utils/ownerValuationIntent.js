const valuation = /(?:оцен(?:ить|и(?!\p{L})|к[аиу])|(?:цен[ауые]|стоимост[ьи]|сколько стоит)|\b(?:valu(?:e|ation)|apprais\w*|estimate|worth|price)\b|\b(?:immobilienbewertung|schätz\w*|wert|preis)\b|\b(?:valor\w*|tasaci[oó]n|cu[aá]nto cuesta|precio)\b|\b(?:estim\w*|combien vaut|valeur|prix)\b|\b(?:wycen\w*|wartoś[ćc]|ile kosztuje)\b|\b(?:värder\w*|värd\w*|vad kostar)\b)/iu
const property = /(?:недвижимост|квартир|дом(?:а|ик|ов)?(?:\s|$|[,.!?])|вилл|объект|жиль[еёя]|апартамент|\b(?:property|apartment|flat|house|home|villa|condo|real estate|immobilie|wohnung|haus|eigentumswohnung|apartamento|vivienda|piso|casa|inmueble|logement|bien immobilier|appartement|maison|mieszkanie|mieszkan\w*|nieruchomoś\w*|domu?|bostad\w*|lägenhet\w*|hus(?:et)?)\b)/iu
const shortcut = /^(?:(?:я )?хочу (?:узнать|понять) стоимость|узнать стоимость|оценить|оценка недвижимости|(?:оцени|оценить|сколько стоит) (?:мой|моя|мою|моё) (?:объект|квартира|квартиру|дом|жильё)|property valuation|estimate value|wert ermitteln|estimar el valor|estimer la valeur|wycena nieruchomości|värdera bostaden)[.!? ]*$/iu
const area = /\d\s*(?:м\s*[²2]|кв\.?\s*м|m\s*[²2]|sqm|sq\.?\s*(?:m|ft)|square (?:feet|met(?:ers|res))|qm|метр(?:а|ов)?(?:\s|$)|metros cuadrados|mètres carrés)/iu

export function sellerValuationIntent(input) {
  const text = input.trim()
  if (shortcut.test(text)) return { draft: '', auto: false }
  if (!valuation.test(text) || !property.test(text)) return null
  return { draft: text.slice(0, 2400), auto: area.test(text) }
}
