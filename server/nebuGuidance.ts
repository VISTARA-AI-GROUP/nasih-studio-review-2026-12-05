import type { Lang } from '../src/types.ts';
import { normalizeArabic } from '../src/utils/opportunityMatcher.ts';

const NEBU = /(?:^|[^\p{L}])(?:[وبفل]?ال)?(?:نبو|نيبو)(?=$|[^\p{L}])|\bnebu\b/iu;
const VALUE_DIFFERENCE = /(?:فرق|فروق)\s+(?:ال)?قيمه|\b(?:value difference|difference (?:in|of) value)\b/i;

/** Only the platform's documented concept, never an item appraisal or a transaction. */
export function isNebuConceptInquiry(
  message: string,
  history: Array<{ role: string; text: string }> = [],
): boolean {
  const text = normalizeArabic(message);
  const topic = NEBU.test(text) || (VALUE_DIFFERENCE.test(text) &&
    history.slice(-4).some(turn => turn.role === 'user' && NEBU.test(normalizeArabic(turn.text))));
  if (!topic) return false;
  if (/سعر|بكام|تقييم|تثمين|مزاد|\b(?:price|worth|apprais\w*|auction|market|invest\w*)\b/i.test(text)) return false;
  if (/\bvalue\s+of\s+(?!nebu\b)/i.test(text)) return false;
  if (/(?:^|\s)(?:[وابف]?)(?:حول|احول|تحويل|اشحن|اسحب|ادفع|استرد|اشتري|رصيد\S*)(?=\s|$)|\b(?:transfer|withdraw|redeem|top\s*up|buy|balance)\b/i.test(text)) return false;
  const valueObject = text.match(/(?:^|\s)(?:ال)?قيمه\s+([^\s،,.؟?!]+)/u)?.[1];
  if (valueObject && !VALUE_DIFFERENCE.test(text) && !NEBU.test(valueObject)) return false;
  return VALUE_DIFFERENCE.test(text) ||
    /ازاي|كيف|اشرح|شرح|فهم|فاهم|موضوع|يعني|ما\s*هو|ما\s*هي|ايه|\b(?:explain|meaning|work|use|what|how)\b/i.test(text);
}

/** Grounded in the existing demo wallet's comparison scale and consent rules. */
export function nebuConceptReply(lang: Lang): string {
  return lang === 'ar'
    ? 'نبو وحدة لتقدير وتسوية القيمة داخل المنصة؛ مقياس المقارنة في النموذج 1 نبو = 1 جنيه مصري.\nفرق القيمة هو الفرق بين قيمتين تتفق عليها الأطراف: لو عرضك 600 نبو وطلبك 900 نبو، فالفرق 300 نبو. ده مثال توضيحي مش تسعير لممتلكاتك.\nالأرصدة والمعاملات هنا محاكاة تجريبية، وليست أموالًا مودعة أو قابلة للسحب. ناصح يشرح؛ أي إجراء يحتاج صلاحياتك وموافقتك الصريحة.'
    : 'Nebu is the platform’s value and settlement unit. This prototype uses 1 Nebu = 1 EGP as a comparison scale.\nThe value difference is the gap between agreed values: offering 600 Nebu toward something valued at 900 leaves a 300 Nebu difference. This is an illustration, not an appraisal.\nBalances and wallet operations here are simulated, not deposited or withdrawable money. Nasih explains; actions require your permissions and explicit approval.';
}
