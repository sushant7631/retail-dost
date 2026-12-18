// Turn the numbers in the shop file into words.
// The phone model is told to say these words as written, so a price
// cannot be rounded or invented on the way to the caller.

const SMALL = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
];

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function numberToWords(value) {
  const number = Math.trunc(Number(value));
  if (!Number.isFinite(number) || number < 0) return String(value);
  if (number < 20) return SMALL[number];
  if (number < 100) {
    const ten = Math.floor(number / 10);
    const rest = number % 10;
    return rest ? `${TENS[ten]}-${SMALL[rest]}` : TENS[ten];
  }
  if (number < 1000) {
    const hundreds = Math.floor(number / 100);
    const rest = number % 100;
    return rest
      ? `${SMALL[hundreds]} hundred ${numberToWords(rest)}`
      : `${SMALL[hundreds]} hundred`;
  }
  if (number < 1000000) {
    const thousands = Math.floor(number / 1000);
    const rest = number % 1000;
    return rest
      ? `${numberToWords(thousands)} thousand ${numberToWords(rest)}`
      : `${numberToWords(thousands)} thousand`;
  }
  return String(number);
}

export function aud(value) {
  return `${numberToWords(value)} Australian dollars`;
}

// Order numbers and postcodes are read one digit at a time.
// 1042 becomes "one zero four two", not "one thousand forty-two".
export function digitsSpoken(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return [...digits].map((digit) => DIGIT_WORDS[Number(digit)]).join(' ');
}

export function speakName(name) {
  return String(name).replace(/\d+/g, (digits) => numberToWords(Number(digits)));
}

// Prose from the shop file: "$499", "31%", "9am", "20km", "30-day", "3 to 5".
export function speakProse(text) {
  let spoken = String(text);
  spoken = spoken.replace(/\$(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/g, (_, dollars, cents) => {
    const amount = numberToWords(Number(String(dollars).replace(/,/g, '')));
    if (cents && Number(cents) > 0) {
      return `${amount} Australian dollars and ${numberToWords(Number(cents))} cents`;
    }
    return `${amount} Australian dollars`;
  });
  spoken = spoken.replace(/(\d+)\s*%/g, (_, number) => `${numberToWords(Number(number))} percent`);
  spoken = spoken.replace(/(\d+)\s*km\b/gi, (_, number) => `${numberToWords(Number(number))} kilometres`);
  spoken = spoken.replace(/(\d+)\s*(am|pm)\b/gi, (_, number, suffix) => {
    return `${numberToWords(Number(number))} ${suffix.toLowerCase()}`;
  });
  spoken = spoken.replace(/\b\d+\b/g, (number) => numberToWords(Number(number)));
  return spoken;
}

// Street numbers stay whole words. A four-digit postcode is read as digits.
export function speakAddress(address) {
  const withPostcode = String(address).replace(/\b(\d{4})\b/g, (_, postcode) => digitsSpoken(postcode));
  return speakProse(withPostcode);
}

export function dot(text) {
  const sentence = String(text).trim();
  if (!sentence) return '';
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
