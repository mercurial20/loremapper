import { mulberry32 } from '../../core/math';
import type { Culture } from '../../model/styles';
import type { SettlementInfo } from './society';

interface Language {
  roots: string;
  endings: string;
  features: Partial<Record<NonNullable<SettlementInfo['feature']>, string>>;
  realm: string;
}

/** Ordinary endings never promise a geographical feature. Only a verified
 * bridge can supply 'bridge', for example. The words are fictional toponyms. */
const languages: Record<Culture, Language> = {
  west: { roots: 'Ar Bel Cal Dor Eld Fen Gor Hal Kel Lor Mar Os Ros Sel Tarn Wyn', endings: 'ton wick ley stow ham en ia', features: { bridge: 'bridge', ford: 'ford', port: 'haven', brook: 'brook', cross: 'cross', wood: 'wood', hill: 'hill' }, realm: 'ia' },
  north: { roots: 'Arne Bir Dal Eir Falk Grim Hald Jor Kald Leiv Nord Ragn Skar Tor Ulf', endings: 'heim gard stad by land hus', features: { port: 'vik', bridge: 'bru', ford: 'vad', hill: 'berg', wood: 'skog' }, realm: 'land' },
  coast: { roots: 'Alba Bella Cir Del Fio Gal Leon Mir Mor Neri Ora Riva Sal Val Vero', endings: 'ara ena ia ona edo ato ino', features: { port: 'porto', bridge: 'ponte', hill: 'monte' }, realm: 'ia' },
  highland: { roots: 'Ard Ben Cairn Dun Eil Glen Innis Ken Mor Strath Tir Var Tor Bre Bal', endings: 'an ach en is ell ar', features: { port: 'mor', ford: 'ath', hill: 'ben' }, realm: 'an' },
  slavic: { roots: 'Берез Бел Вел Вишн Дуб Злат Камен Клен Мир Нов Рад Слав Стар Тих Черн Яр', endings: 'ово ск ин ич ичи град ов олье', features: { bridge: 'омостье', ford: 'оброд', hill: 'огорье', wood: 'олесье' }, realm: 'ия' },
  desert: { roots: 'Az Bah Dar El Far Hal Jir Kar Mal Naz Qad Ras Saf Tar Yal Zar', endings: 'ad an ir a at im un', features: { port: 'mina', hill: 'tal' }, realm: 'an' },
  nomad: { roots: 'Ақ Алтын Арқа Боз Бөрі Жар Жеті Көк Қара Қос Қызыл Ор Сары Тал Темір Ұлы Ай Күміс Асыл Құт Нұр Жібек Қыран Бес Қырық Жасыл Шолпан Тұран Қоңыр Мерей Арқар Самал Баян Жұлдыз Тұлпар Қанат Жайлау Шыңғыс Керей Жаңа', endings: 'кент жұрт мекен қоныс қора орда жайлау қыстау ұя бекет қазына бақ базар қырат', features: { port: 'айлақ', ford: 'өткел', bridge: 'көпір', brook: 'бұлақ', wood: 'тоғай', hill: 'төбе' }, realm: ' елі' },
  east: { roots: 'An Bai Chang Dong Feng Gao Han Jin Lan Long Nan Qing Song Tian Yun Zhao', endings: 'an cheng zhou li yang ping ling', features: { bridge: 'qiao', port: 'gang', hill: 'shan', wood: 'lin' }, realm: 'guo' },
};

/** A custom language is written as roots | endings. A single list also works. */
export function languageOf(vocabulary = '', salt = 0, reserved: string[] = []) {
  const words = (s = '') => s.split(/[,;\n]/).map((x) => x.trim().slice(0, 42)).filter(Boolean);
  const [a, b] = vocabulary.slice(0, 3000).split('|');
  const roots = words(a), endings = words(b);
  const used = new Set(reserved);
  return (culture: Culture, info: SettlementInfo, realm = false) => {
    const random = mulberry32(info.seed + salt + (realm ? 257 : 0));
    const pick = (list: string[]) => list[Math.floor(random() * list.length)];
    const lang = languages[culture] ?? languages.west;
    const base = roots.length ? roots : lang.roots.split(' ');
    const suffixes = endings.length ? endings : roots.length ? [''] : lang.endings.split(' ');
    const precise = !roots.length && info.feature && random() < 0.38 ? lang.features[info.feature] : undefined;
    const join = /[а-яәғқіңөұүһ]/i.test(base[0]) ? ['а', 'е', 'и', 'ар', 'ал', 'ен', 'ор', ''] : ['a', 'i', 'o', 'ar', 'en', 'al', 'er', ''];
    for (let i = 0; ; i++) {
      const suffix = realm ? (roots.length || endings.length ? pick(suffixes) : lang.realm) : precise && i < 3 ? precise : pick(suffixes);
      const compound = !roots.length && (culture === 'nomad' || culture === 'east' || culture === 'slavic');
      const mid = !compound && !roots.length && (i > 1 || random() < 0.2) ? pick(join) : '';
      let stem = pick(base) + mid;
      if (!roots.length && culture === 'coast' && /[aeiou]$/.test(stem) && /^[aeiou]/.test(suffix)) stem = stem.slice(0, -1);
      if (!roots.length && culture === 'slavic' && suffix === 'град') stem += 'о';
      if (!roots.length && culture === 'nomad' && i >= 4 && !realm) stem = pick(['Ескі', 'Жаңа', 'Үлкен', 'Кіші', 'Жоғарғы', 'Төменгі']) + ' ' + stem;
      const word = stem + suffix + (i > 15 ? ' ' + (i - 14) : '');
      if (used.has(word)) continue;
      used.add(word);
      return word;
    }
  };
}
