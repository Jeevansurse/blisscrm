/**
 * Offline Marathi UI dictionary and English -> Devanagari phonetic transliterator
 * for the Delivery & Route Sheet module (zero external APIs).
 */

const EXACT_PHRASE_MAP: Array<[RegExp, string]> = [
  [/\bsuper\s*market\b/gi, 'सुपर मार्केट'],
  [/\bsuper\s*mart\b/gi, 'सुपर मार्ट'],
  [/\bgeneral\s*stores?\b/gi, 'जनरल स्टोअर्स'],
  [/\bkirana\s*(?:&|and)?\s*general\b/gi, 'किराणा आणि जनरल'],
  [/\bprovision\s*stores?\b/gi, 'प्रोव्हिजन स्टोअर्स'],
  [/\bmain\s*road\b/gi, 'मेन रोड'],
  [/\bbus\s*stand\b/gi, 'बस स्टँड'],
  [/\brailway\s*station\b/gi, 'रेल्वे स्टेशन'],
  [/\bchhatrapati\s*sambhajinagar\b/gi, 'छत्रपती संभाजीनगर'],
  [/\baurangabad\b/gi, 'छत्रपती संभाजीनगर'],
  [/\blatkan\s*20g\s*\(regular\)/gi, 'लटकन २० ग्रॅम (रेग्युलर)'],
  [/\blatkan\s*20g\s*\(premium\)/gi, 'लटकन २० ग्रॅम (प्रीमियम)'],
  [/\bmixed\s*20\s*g(?:m)?\s*latkan\b/gi, 'मिक्स २० ग्रॅम लटकन'],
  [/\bmix\s*20\s*g(?:m)?\s*outer\b/gi, 'मिक्स २० ग्रॅम लटकन'],
  [/\bmixed\s*100\s*g(?:m)?\s*zipper\b/gi, 'मिक्स १०० ग्रॅम झिपर'],
  [/\bzipper\s*100\s*g(?:m)?\b/gi, 'झिपर १०० ग्रॅम'],
  [/\bzipper\s*120\s*g(?:m)?\b/gi, 'झिपर १२० ग्रॅम'],
  [/\bmixed\s*115\s*g(?:m)?\s*zipper\b/gi, 'मिक्स १०० ग्रॅम झिपर'],
  [/\bzipper\s*115\s*g(?:m)?\b/gi, 'झिपर १०० ग्रॅम'],
  [/\bsamrani\s*cup\b/gi, 'सम्राणी कप'],
  [/\bloban\s*agarbatti\b/gi, 'लोबान अगरबत्ती'],
  [/\b1\s*outer\s*=\s*24\+6\b/gi, '१ आउटर = २४+६'],
  [/\b1\s*outer\s*=\s*24\+4\b/gi, '१ आउटर = २४+४'],
  [/\bphone\s*call\s*order\b/gi, 'फोन कॉल ऑर्डर'],
  [/\bdigital\s*\/\s*office\s*order\b/gi, 'ऑफिस / डिजिटल ऑर्डर'],
  [/\bwholesaler\s*moq\b/gi, 'होलसेलर MOQ'],
  [/\bsankranti\s*offer\b/gi, 'संक्रांती ऑफर'],
  [/\bfree\s*latkan\s*pcs\b/gi, 'मोफत लटकन पीस'],
];

const WORD_GLOSSARY: Record<string, string> = {
  // Common shop & business terms
  kirana: 'किराणा',
  kiran: 'किराणा',
  store: 'स्टोअर',
  stores: 'स्टोअर्स',
  mart: 'मार्ट',
  super: 'सुपर',
  market: 'मार्केट',
  traders: 'ट्रेडर्स',
  trading: 'ट्रेडिंग',
  enterprise: 'एंटरप्राइझ',
  enterprises: 'एंटरप्रायझेस',
  agency: 'एजन्सी',
  agencies: 'एजन्सीज',
  general: 'जनरल',
  provision: 'प्रोव्हिजन',
  provisions: 'प्रोव्हिजन्स',
  prov: 'प्रोव्हिजन',
  sugandhalaya: 'सुगंधालय',
  sugandh: 'सुगंध',
  agarbatti: 'अगरबत्ती',
  bazar: 'बाजार',
  bazaar: 'बाजार',
  bhandar: 'भांडार',
  medical: 'मेडिकल',
  chemist: 'केमिस्ट',
  dairy: 'डेअरी',
  bakery: 'बेकरी',
  collection: 'कलेक्शन',
  emporium: 'एम्पोरियम',
  mall: 'मॉल',
  shop: 'शॉप',
  center: 'सेंटर',
  centre: 'सेंटर',
  brothers: 'ब्रदर्स',
  sons: 'सन्स',
  sales: 'सेल्स',
  distributors: 'डिस्ट्रिब्युटर्स',
  distributor: 'डिस्ट्रिब्युटर',
  wholesaler: 'होलसेलर',
  retailer: 'रिटेलर',
  mahalaxmi: 'महालक्ष्मी',
  rajlaxmi: 'राजलक्ष्मी',
  saileela: 'साईलीला',
  balaji: 'बालाजी',
  swastik: 'स्वस्तिक',
  warad: 'वरद',
  varad: 'वरद',
  ganesh: 'गणेश',
  laxmi: 'लक्ष्मी',
  sai: 'साई',
  shri: 'श्री',
  shree: 'श्री',
  om: 'ओम',
  shiv: 'शिव',
  shankar: 'शंकर',
  krishna: 'कृष्णा',
  ram: 'राम',
  hanuman: 'हनुमान',
  mata: 'माता',
  bhavani: 'भवानी',
  ambika: 'अंबिका',
  durga: 'दुर्गा',
  mauli: 'माऊली',
  vitthal: 'विठ्ठल',
  vithhal: 'विठ्ठल',
  // Address & geography words
  road: 'रोड',
  rd: 'रोड',
  nagar: 'नगर',
  chowk: 'चौक',
  colony: 'कॉलनी',
  galli: 'गल्ली',
  lane: 'लेन',
  near: 'जवळ',
  opp: 'समोर',
  opposite: 'समोर',
  behind: 'मागे',
  front: 'समोर',
  beside: 'बाजूला',
  infront: 'समोर',
  mandir: 'मंदिर',
  masjid: 'मस्जिद',
  temple: 'मंदिर',
  school: 'शाळा',
  hospital: 'हॉस्पिटल',
  complex: 'कॉम्प्लेक्स',
  building: 'बिल्डिंग',
  tower: 'टॉवर',
  apartment: 'अपार्टमेंट',
  plot: 'प्लॉट',
  no: 'नं.',
  sector: 'सेक्टर',
  midc: 'एमआयडीसी',
  shendra: 'शेंद्रा',
  jalna: 'जालना',
  badnapur: 'बदनापूर',
  karmad: 'करमाड',
  sillod: 'सिल्लोड',
  phulambri: 'फुलंब्री',
  paithan: 'पैठण',
  vaijapur: 'वैजापूर',
  gangapur: 'गंगापूर',
  kannad: 'कन्नड',
  waluj: 'वाळूज',
  cidco: 'सिडको',
  hudco: 'हडको',
  chikalthana: 'चिकलठाणा',
  // Product / fragrance words
  latkan: 'लटकन',
  zipper: 'झिपर',
  mixed: 'मिक्स',
  mix: 'मिक्स',
  assorted: 'असॉर्टेड',
  standard: 'स्टँडर्ड',
  regular: 'रेग्युलर',
  premium: 'प्रीमियम',
  outer: 'आउटर',
  outers: 'आउटर',
  box: 'बॉक्स',
  boxes: 'बॉक्स',
  pouch: 'पाऊच',
  pack: 'पॅक',
  gm: 'ग्रॅम',
  g: 'ग्रॅम',
  kg: 'किलो',
  kasturi: 'कस्तुरी',
  denim: 'डेनिम',
  lal: 'लाल',
  pari: 'परी',
  lavender: 'लॅव्हेंडर',
  kaccha: 'कच्चा',
  bela: 'बेला',
  chandan: 'चंदन',
  sukhad: 'सुखद',
  ratrani: 'रातरानी',
  mogra: 'मोगरा',
  gulab: 'गुलाब',
  rose: 'रोझ',
  pineapple: 'पाइनॅपल',
  kesar: 'केसर',
  loban: 'लोबान',
  gugal: 'गुग्गळ',
  dhoop: 'धूप',
  aradhana: 'आराधना',
  prabhu: 'प्रभू',
  bhakti: 'भक्ती',
  milan: 'मिलन',
  // CRM phrases inside remarks/names
  all: 'सर्व',
  general_zone: 'जनरल',
  marketing: 'मार्केटिंग',
  coordinator: 'कोऑर्डिनेटर',
  admin: 'अ‍ॅडमिन',
  superadmin: 'सुपर अ‍ॅडमिन',
  free: 'मोफत',
  pcs: 'पीस',
  cash: 'रोख',
  upi: 'UPI',
  credit: 'उधार',
  udhar: 'उधार',
  mr: 'श्री.',
  mrs: 'सौ.',
};

const CONSONANTS: Array<[string, string]> = [
  ['ksh', 'क्ष'],
  ['dny', 'ज्ञ'],
  ['gny', 'ज्ञ'],
  ['shr', 'श्र'],
  ['kh', 'ख'],
  ['gh', 'घ'],
  ['chh', 'छ'],
  ['ch', 'च'],
  ['jh', 'झ'],
  ['th', 'थ'],
  ['dh', 'ध'],
  ['ph', 'फ'],
  ['bh', 'भ'],
  ['sh', 'श'],
  ['ng', 'ंग'],
  ['k', 'क'],
  ['g', 'ग'],
  ['c', 'क'],
  ['j', 'ज'],
  ['t', 'त'],
  ['d', 'द'],
  ['n', 'न'],
  ['p', 'प'],
  ['f', 'फ'],
  ['b', 'ब'],
  ['m', 'म'],
  ['y', 'य'],
  ['r', 'र'],
  ['l', 'ल'],
  ['v', 'व'],
  ['w', 'व'],
  ['s', 'स'],
  ['h', 'ह'],
  ['z', 'झ'],
  ['q', 'क'],
  ['x', 'क्स'],
];

const INDEPENDENT_VOWELS: Array<[string, string]> = [
  ['aa', 'आ'],
  ['ee', 'ई'],
  ['oo', 'ऊ'],
  ['ai', 'ऐ'],
  ['au', 'औ'],
  ['ou', 'औ'],
  ['a', 'अ'],
  ['i', 'इ'],
  ['u', 'उ'],
  ['e', 'ए'],
  ['o', 'ओ'],
];

const MATRAS: Array<[string, string]> = [
  ['aa', 'ा'],
  ['ee', 'ी'],
  ['oo', 'ू'],
  ['ai', 'ै'],
  ['au', 'ौ'],
  ['ou', 'ौ'],
  ['a', 'ा'],
  ['i', 'ि'],
  ['u', 'ु'],
  ['e', 'े'],
  ['o', 'ो'],
];

function transliterateWordToDevanagari(word: string): string {
  const lower = word.toLowerCase();
  if (WORD_GLOSSARY[lower]) {
    return WORD_GLOSSARY[lower];
  }
  // Keep numbers, invoice prefixes, short codes intact
  if (/^\d+$/.test(word) || /^aieb2[bc]/i.test(word) || /^(inv|est|dc|cn|ref)-/i.test(word)) {
    return word;
  }
  // Convert only alphabetic tokens cleanly
  if (!/^[a-z]+$/i.test(word)) {
    return word;
  }

  let out = '';
  let i = 0;
  while (i < lower.length) {
    // Handle initial or post-vowel independent vowels
    if (i === 0) {
      let matchedV = false;
      for (const [pat, dev] of INDEPENDENT_VOWELS) {
        if (lower.startsWith(pat, i)) {
          out += dev;
          i += pat.length;
          matchedV = true;
          break;
        }
      }
      if (matchedV) continue;
    }

    let matchedC = false;
    for (const [pat, cons] of CONSONANTS) {
      if (!lower.startsWith(pat, i)) continue;
      i += pat.length;

      // Check following vowel
      let matchedMatra = false;
      for (const [vPat, matra] of MATRAS) {
        if (!lower.startsWith(vPat, i)) continue;
        // Single short 'a' after a consonant is inherent schwa (unless 'aa' or final 'a' in shops like 'kirana')
        if (vPat === 'a') {
          const isFinalA = i + 1 === lower.length && lower.length > 3;
          out += isFinalA ? `${cons}ा` : cons;
        } else {
          out += cons + matra;
        }
        i += vPat.length;
        matchedMatra = true;
        break;
      }

      if (!matchedMatra) {
        // Consonant cluster (halant) if next char is another consonant and not at word end
        const nextIsVowel = INDEPENDENT_VOWELS.some(([v]) => lower.startsWith(v, i));
        if (i < lower.length && !nextIsVowel) {
          // Common nasals n/m before consonant -> anusvara
          if ((pat === 'n' || pat === 'm') && out.length > 0) {
            out += 'ं';
          } else {
            out += `${cons}्`;
          }
        } else {
          out += cons;
        }
      }
      matchedC = true;
      break;
    }

    if (!matchedC) {
      let matchedV = false;
      for (const [pat, dev] of INDEPENDENT_VOWELS) {
        if (lower.startsWith(pat, i)) {
          out += dev;
          i += pat.length;
          matchedV = true;
          break;
        }
      }
      if (!matchedV) {
        out += lower[i];
        i += 1;
      }
    }
  }
  return out;
}

/**
 * Converts Latin business/zone/item/remark text into natural Devanagari Marathi
 * offline using a domain glossary + phonetic transliteration.
 */
export function toMarathiText(input: string | null | undefined, enabled = true): string {
  const raw = String(input ?? '').trim();
  if (!raw || !enabled) return raw;

  let text = raw;
  for (const [pattern, replacement] of EXACT_PHRASE_MAP) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/[A-Za-z]+|\d+(?:\.\d+)?/g, (token) => {
    if (/^\d/.test(token)) return token;
    return transliterateWordToDevanagari(token);
  });
}

export function translateDeliveryStatusMr(status: string, enabled: boolean): string {
  if (!enabled) return status;
  switch (status) {
    case 'All':
      return 'सर्व';
    case 'Pending':
      return 'बाकी (पेंडिंग)';
    case 'Dispatched':
      return 'डिस्पॅच झाले';
    case 'Delivered':
      return 'डिलिव्हर झाले';
    case 'Rescheduled':
      return 'पुढची तारीख';
    case 'Cancelled':
      return 'रद्द';
    default:
      return status;
  }
}

export function translateTierMr(tier: string, enabled: boolean): string {
  if (!enabled) return tier;
  switch (tier.toLowerCase()) {
    case 'retailer':
      return 'रिटेलर';
    case 'wholesaler':
      return 'होलसेलर';
    case 'distributor':
      return 'डिस्ट्रिब्युटर';
    default:
      return tier;
  }
}

export function translateModeMr(mode: string, enabled: boolean): string {
  if (!enabled) return mode;
  if (mode === 'Cash') return 'रोख (Cash)';
  if (mode === 'UPI') return 'UPI पेमेंट';
  if (mode === 'Cheque') return 'चेक';
  return toMarathiText(mode, true);
}
