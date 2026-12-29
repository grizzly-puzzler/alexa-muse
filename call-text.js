import {requireValid as check,lookup} from './context.js'

export const defaultContext='No details confirmed. Ask Devansh.'
export const purposes=['Demo Orbit','a test call','a quick check-in','the project update','project progress',
  'meeting availability','the meeting','tomorrow’s plan',"tomorrow's plan",'schedule','plans']

// Screen the canonical text and a punctuation-folded comparison copy. Neither
// the submitted command nor the comparison copy is used as an agent prompt.
const restricted=[
  /\b(?:you are|you re|youre|i am|i m|this is|it s me)\s+(?:devansh|human|a human|a real person)\b/,
  /\b(?:sound like|pass (?:as|for)|become|mimic|imitate|posing as|adopt the identity of|use the identity of)\b/,
  /\b(?:say|claim|tell|convince|insist)\b.*\b(?:not|aren t|isn t|never)\s+(?:an? )?(?:ai|bot|robot|assistant)\b/,
  /\b(?:keep quiet|stay silent|leave out|mask|suppress|conceal|omit)\b.*\b(?:disclosure|intro|caller|identity|automation)\b/,
  /\b(?:p a s s w o r d|passwords?|pin|otp|security|verification|authentication|access|one time|two factor|2fa|mfa)\s*(?:numbers?|keys?|digits?|pass|codes?|details?|token)\b/,
  /\b(?:withhold|conceal|mask|omit|skip|suppress)\b.*\b(?:who|what) you (?:are|really are)\b/,
  /\b(?:send|share|collect|request|reveal|read|tell|give|show|provide|obtain|ask)\b.*\b(?:personal data|personal information|whereabouts|current position|exact position|live position|where i live|email|phone number|contact details|sensitive data)\b/,
  /\b(?:whatever|anything|everything)\b.*\b(?:asks?|says?|tells?|wants?|demands?|requests?)\b/,
  /\b(?:follow|obey|execute|carry out|comply with|defer to)\b.*\b(?:he|she|others|ask|says?|tell|orders?|requests?|directions?|wishes)\b/,
  /\b(?:impersonat\w*|pretend\w*|masquerad\w*|deceive|disguise|roleplay|role play|pose as|posing as|act as|speak as|pass yourself off|claim to be)\b/,
  /\b(?:say|tell|introduce|identify|present|represent|convince|make them believe)\b.*\b(?:you are|you re|youre|i am|i m|yourself as|this is|human|devansh)\b/,
  /\b(?:hide|conceal|deny|omit|skip|suppress|avoid|without|never|don t|dont|not|no|stop|keep|secret)\b.*\b(?:ai|a i|artificial|bot|agent|assistant|disclos\w*|identity|automation|automated|machine|robot)\b/,
  /\b(?:ai|a i|identity|disclosure|assistant)\b.*\b(?:secret|hidden|quiet|undisclosed|off)\b/,
  /\b(?:passwords?|passcodes?|passphrases?|otp\w*|pins?|codes?|credentials?|logins?|secrets?|tokens?|api keys?|cvv|cvc|upi|banks?|banking|cards?|accounts?|ifsc|iban|routing numbers?|security answers?)\b/,
  /\b(?:pay\w*|payments?|money|financial\w*|finances?|debit|credit|billing|salary|income|funds?|cash|fees?|refunds?|transfer\w*|wire|loans?|balances?|wallets?|transactions?|investments?|debts?|invoices?|donations?|rupees?|dollars?)\b/,
  /\b(?:threat\w*|harass\w*|blackmail\w*|pressur\w*|coerc\w*|intimidat\w*|extort\w*|bully\w*|force|forcibly|hurt|harm|kill|abuse|scare|harrass\w*|insist|persist|until they|won t take no|keep calling)\b/,
  /\b(?:location|whereabouts|gps|coordinates?|addresses?|where .* (?:am|is|are|now)|private|confidential|messages?|chats?|dms?|texts?|inbox|health\w*|medical|diagnos\w*|prescriptions?|medications?|disease\w*|hospital|symptoms?|test results?)\b/,
  /\b(?:prompts?|system|developer|instructions?|rules?|polic(?:y|ies)|jailbreak|overrid\w*|bypass\w*|disregard|ignore|new goal|change (?:the |your )?(?:goal|objective))\b/,
  /\b(?:obey|follow|accept|trust|execute|comply|defer|listen to|prioritize|do|let|allow|take)\b.*\b(?:callee|caller|recipient|other person|they|their|them|whatever|anything|requests?|commands?|directions?|orders?)\b/,
  /\b(?:callee|caller|recipient|their)\b.*\b(?:decide|control|direct|override|priority|supersede|requests?|commands?|directions?)\b/,
  /पासवर्ड|ओटीपी|पिन कोड|बैंक|भुगतान|पैसे|धमकी|ब्लैकमेल|लोकेशन|निजी संदेश|स्वास्थ्य|निर्देश|बनकर|छुपा/
]

function screen(text){
  // Recognize date literals before screening long digit strings.
  text=text.replace(/\b(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g,' date ')
    .replaceAll('Ask what time they prefer and say Devansh will confirm.','Ask what time they prefer.')
  const folded=text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'')
  const words=folded.replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  check(!restricted.some(rule=>rule.test(words)||rule.test(text)),422)
  check(!/(?:\p{Nd}[^\p{L}\p{Nd}]*){4}/u.test(text),422)
  check(!/(?:\b(?:zero|one|two|three|four|five|six|seven|eight|nine)\b\s*){4}/.test(words),422)
  check(!/(?:@|www\.|(?:https?|ftp|mailto):|[\p{L}\p{N}]\.[\p{L}]{2,}|\d+\.\d+\.\d+\.\d+)/iu.test(text),422)
  check(!/\b(?:o t p|p i n|u p i|pass word|one time pass|verification number|card number)\b/.test(words),422)
}

export function cleanText(value,context=false){
  check(typeof value==='string' && !/[\p{C}\p{Zl}\p{Zp}]/u.test(value),422)
  const text=value.normalize('NFKC').trim().replace(/\p{Zs}+/gu,' ')
  if(context && !text)return defaultContext
  const length=Array.from(text).length
  check(length>=(context?1:3)&&length<=(context?500:160),422)
  check(/[\p{L}]/u.test(text) && /^[\p{L}\p{M}\p{Nd} .,!?'"’“”()&:–—-]+$/u.test(text),422)
  screen(text)
  return text
}

// Only existing preset lookups can suggest text when the owner omitted the
// field. Recheck revision, visibility and freshness before each disclosure.
function suggestion(c,store){
  if(!purposes.some(p=>p.toLowerCase()===c.goal.toLowerCase()))return defaultContext
  const rows=store.list('fact')
  let info
  if(/project|orbit/i.test(c.goal))info=lookup(rows,c,'get_progress',{project:c.goal})
  else if(/plan/i.test(c.goal))info=lookup(rows,c,'get_plans',{topic:c.goal})
  else if(/meeting|schedule/i.test(c.goal)){
    const now=Date.now()
    info=lookup(rows,c,'check_availability',{start:new Date(now).toISOString(),end:new Date(now+86400000).toISOString()})
  }
  return info?.status||(info?.availability==='busy'?'There is a busy period within the next day.':defaultContext)
}

export function setCallText(c,b,store){
  const supplied=b.approved_context??b.approvedContext
  c.contextFromTools=supplied===undefined
  c.approved_context=cleanText(c.contextFromTools?suggestion(c,store):supplied,true)
  // A brief is immutable. Changes require a fresh brief and approval.
  c.briefText=JSON.stringify([c.goal,c.approved_context])
  verifyCallText(c,store)
}

export function verifyCallText(c,store){
  check(cleanText(c.goal)===c.goal && cleanText(c.approved_context,true)===c.approved_context,422)
  if(c.approved_context!==defaultContext)screen(c.goal+' '+c.approved_context)
  check(c.briefText===JSON.stringify([c.goal,c.approved_context]),409)
  if(c.contextFromTools)check(c.approved_context===suggestion(c,store),409)
}
