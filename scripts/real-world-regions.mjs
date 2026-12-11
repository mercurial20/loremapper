// The regions of the real Earth there are maps of (see build-real-world.mjs): the rectangle of
// each, and what the build has to be told of it.
//
//   lon, lat    the rectangle's middle; widthKm its width; W, H its grid, cells
//   z           the zoom of the tiles its heights are taken from: a pixel about a cell or under
//   summits     how many summits are named, at most
//   must        summits it must have: an English name and the height it is known to have, metres;
//               one the land does not bear out stops the build
//   shallow     Natural Earth's lines are cut but a little into the land (where the heads of its rivers touch across the divides)
//   sinks       where rivers end inland (salt lakes and pans; those Natural Earth calls salt lakes need no telling)
//   courses     rivers to be held to Natural Earth's line on this map alone (as COURSES are on all)
//   arms        a delta's arms besides the one its river runs along: the river, and Natural Earth's name for the arm
//   inflow      rivers that come in over the edge, or from ice and snow the rain does not tell of: a place on
//               one near where it does, and its water, m³/s

/** Wikidata's records of summits that say the same thing twice, or are doubtful. */
export const LEAVE = ['Q20517059', 'Q3495451', 'Q890673', 'Q891735', 'Q16369795', 'Q3307485', 'Q3652978', 'Q485550', 'Q725591', 'Q3334454', 'Q21154924', 'Q14515922', 'Q2244727', 'Q2500342', 'Q2671162'];

/** Names it gives awkwardly. */
export const NAMES = {
  Q768437: { en: 'Donguz-Orun', ru: 'Донгузорун' },
  Q130018: { en: 'Denali', ru: 'Денали' },
  Q500275: { en: 'Yushan', ru: 'Юйшань' },
  Q5059: { en: 'Aoraki / Mount Cook', ru: 'Аораки (гора Кука)' },
};

/** Summits it has no usable record of. */
export const EXTRA = [
  { en: 'Mount Bazardüzü', ru: 'Базардюзю', lon: 47.8583, lat: 41.2205, m: 4466 },
  { en: 'Kangchenjunga', ru: 'Канченджанга', lon: 88.1475, lat: 27.7025, m: 8586 },
  { en: 'Anamudi', ru: 'Анаймуди', lon: 77.0617, lat: 10.1697, m: 2695 },
  // (those with a number have a record, with its place too roughly told)
  { q: 'Q215471', en: 'Mount Hermon', ru: 'Хермон', lon: 35.8575, lat: 33.4161, m: 2814 },
  { q: 'Q172070', en: 'Mount Kenya', ru: 'Кения', lon: 37.3083, lat: -0.1508, m: 5199 },
  { q: 'Q818467', en: 'Volcán Tajumulco', ru: 'Тахумулько', lon: -91.9033, lat: 15.0439, m: 4203 },
  { q: 'Q494645', en: 'Hallasan', ru: 'Халласан', lon: 126.5292, lat: 33.3617, m: 1947 },
  { q: 'Q216059', en: 'Mount Tai', ru: 'Тайшань', lon: 117.1006, lat: 36.2558, m: 1545 },
  { q: 'Q210252', en: 'Klyuchevskaya Sopka', ru: 'Ключевская Сопка', lon: 160.6436, lat: 56.0556, m: 4754 },
  { q: 'Q870063', en: 'Hkakabo Razi', ru: 'Хкакабо Рази', lon: 97.535, lat: 28.3283, m: 5881 },
];

/** Straits between two sides of one land, narrower than a map's cells: the way through, longitude and latitude. */
export const PASSES = [
  { name: 'the Bosphorus', way: [[29.14, 41.28], [29.07, 41.17], [29.05, 41.1], [29.03, 41.04], [28.98, 41.0], [28.95, 40.93]] },
  { name: 'the Dardanelles', way: [[27.0, 40.52], [26.7, 40.39], [26.5, 40.23], [26.38, 40.14], [26.3, 40.06], [26.15, 40.01], [26.0, 39.99]] },
  { name: 'the Kerch Strait', way: [[36.5, 45.6], [36.65, 45.4], [36.55, 45.25], [36.45, 45.05]] },
  { name: 'the Golden Gate', way: [[-122.7, 37.77], [-122.48, 37.82], [-122.4, 37.84], [-122.33, 37.7], [-122.15, 37.55]] },
  { name: 'San Pablo Bay', way: [[-122.4, 37.84], [-122.42, 37.97], [-122.35, 38.07]] },
  { name: 'the Pará', way: [[-51.3, -0.75], [-51.0, -1.15], [-50.75, -1.55], [-50.4, -1.8], [-49.9, -1.75], [-49.4, -1.65], [-48.9, -1.4], [-48.5, -1.0]] },
  { name: 'the Strait of Magellan', way: [[-68.2, -52.42], [-69.0, -52.45], [-69.6, -52.5], [-70.0, -52.63], [-70.4, -52.75], [-70.6, -53.0], [-70.75, -53.5], [-70.95, -53.83], [-71.4, -53.85], [-71.9, -53.65], [-72.4, -53.45], [-73.0, -53.2], [-73.6, -52.92], [-74.3, -52.72], [-74.9, -52.6]] },
];

/** River mouths wide as a sea: where Natural Earth has the sea, what lies under a height is it (the tiles hold the tops of the woods on its banks, and the river's own level). */
export const ESTUARIES = [{ name: 'the Amazon', at: [-50.6, -1.0], km: 330, under: 60 }, { name: 'the St. Lawrence', at: [-70.0, 47.6], km: 260, under: 250 }];

/** Rivers whose way Natural Earth tells only in part: by the towns they pass, from their head down; or a part of its line that is to be held to. */
export const COURSES = [
  { name: 'the St. Clair and the Detroit', way: [[-82.4, 43.05], [-82.5, 42.6], [-82.7, 42.45], [-82.95, 42.35], [-83.12, 42.2], [-83.15, 42.0]] },
  { name: 'the Niagara', way: [[-78.95, 42.8], [-78.9, 42.92], [-79.02, 43.05], [-79.05, 43.17], [-79.07, 43.35]] },
  {
    en: 'St. Lawrence',
    ru: 'Святого Лаврентия',
    way: [[-76.6, 44.15], [-76.2, 44.28], [-75.79, 44.5], [-75.3, 44.82], [-74.71, 45.0], [-74.3, 45.18], [-73.9, 45.38], [-73.55, 45.5], [-73.35, 45.8], [-73.1, 46.05], [-72.5, 46.35], [-71.9, 46.6], [-71.25, 46.75], [-70.85, 46.98], [-70.4, 47.3], [-69.9, 47.7], [-69.4, 48.05], [-68.8, 48.4]],
  },
  // (Natural Earth's own line, laid whatever the land says: in a plain of canals and dammed hollows the water finds other ways)
  { line: 'Tigris', box: [43, 32.4, 46.2, 34.8] },
  { line: 'Nile', box: [30, 26, 32, 30.5] },
  { line: 'Rosetta Branch', box: [30, 30, 32, 32] },
  // (through the gorges about Namcha Barwa)
  { name: 'the Brahmaputra', way: [[94.36, 29.31], [94.65, 29.48], [94.9, 29.65], [95.0, 29.85], [95.1, 29.93], [95.2, 29.75], [95.3, 29.45], [95.25, 29.28], [95.0, 29.1], [94.8, 28.85], [94.98, 28.6], [95.05, 28.3], [95.3, 28.08]] },
];

/** Divides that Natural Earth's lines run together over: a place on each, and how far about it the land itself tells. */
export const DIVIDES = [
  { name: 'Lake Erie and the Ohio', at: [-81.45, 41.0], km: 25 },
  { name: 'Lake Michigan and Lake Huron', at: [-84.75, 44.65], km: 30 },
];

/** Lands watered from rivers through all of history. */
export const GREEN = [
  { name: 'the Nile delta', about: [[29.95, 31.15], [29.95, 30.85], [30.5, 30.5], [31.05, 30.0], [31.3, 30.0], [31.75, 30.5], [32.2, 30.95], [32.0, 31.3], [31.4, 31.5], [30.8, 31.5], [30.35, 31.4]] },
  { name: 'the Fayum', about: [[30.4, 29.45], [30.9, 29.5], [30.98, 29.25], [30.5, 29.12]] },
  { name: 'Mesopotamia', about: [[43.6, 33.6], [44.1, 34.1], [44.9, 33.8], [45.4, 33.0], [46.3, 32.5], [47.2, 31.9], [47.9, 31.3], [48.5, 30.4], [48.0, 30.2], [47.3, 30.7], [46.2, 31.0], [45.2, 31.4], [44.4, 31.7], [44.0, 32.2], [43.6, 33.0]] },
  { name: 'Susiana', about: [[48.1, 32.3], [49.0, 32.2], [49.0, 31.2], [48.3, 30.8], [48.0, 31.6]] },
  { name: 'the Ghouta', about: [[36.1, 33.65], [36.6, 33.65], [36.55, 33.35], [36.15, 33.38]] },
  { name: 'Ferghana', about: [[70.5, 40.9], [71.3, 41.15], [72.2, 41.05], [72.9, 40.85], [72.8, 40.45], [72.0, 40.25], [71.0, 40.25], [70.4, 40.45]] },
  { name: 'the Zeravshan', about: [[64.1, 39.95], [64.7, 40.25], [65.6, 40.2], [66.9, 39.9], [67.4, 39.65], [66.8, 39.45], [65.5, 39.9], [64.6, 39.6], [64.1, 39.6]] },
  { name: 'Khwarazm', about: [[58.8, 42.6], [59.6, 43.0], [60.3, 42.4], [61.0, 41.75], [61.2, 41.3], [60.4, 41.3], [59.6, 41.8], [58.7, 42.2]] },
  { name: 'Merv', about: [[61.4, 37.7], [61.6, 38.0], [62.0, 38.15], [62.4, 37.95], [62.6, 37.6], [62.4, 37.3], [62.2, 36.9], [61.9, 37.1], [61.6, 37.4]] },
  { name: 'Chach', about: [[68.5, 41.2], [69.2, 41.5], [69.6, 41.2], [69.3, 40.75], [68.6, 40.65]] },
  { name: 'Kashgar', about: [[75.8, 39.65], [76.7, 39.65], [77.7, 38.6], [77.3, 38.1], [76.3, 38.8]] },
  { name: 'the Punjab', about: [[71.0, 32.1], [71.8, 32.4], [72.9, 32.8], [74.1, 32.7], [75.2, 32.3], [76.1, 31.7], [76.9, 30.9], [76.6, 30.0], [75.7, 29.8], [74.8, 29.9], [73.8, 30.0], [73.0, 29.5], [72.2, 29.2], [71.5, 28.6], [70.6, 28.1], [69.8, 28.3], [70.3, 29.2], [70.7, 30.1], [70.8, 31.2]] },
  { name: 'Sindh', about: [[68.2, 28.2], [68.9, 28.6], [69.6, 28.5], [69.5, 27.9], [69.0, 27.3], [69.1, 26.5], [69.2, 25.6], [69.3, 24.9], [68.6, 24.3], [67.8, 24.3], [67.5, 24.8], [68.0, 25.5], [67.9, 26.3], [67.4, 26.9], [67.6, 27.7]] },
];

/** Rivers Natural Earth names awkwardly, by the name it gives. */
export const RIVER_NAMES = {
  Balak: { en: 'Barak', ru: 'Барак' },
  Masi: { en: 'Musi', ru: 'Муси' },
  Hudi: { en: 'Huai', ru: 'Хуайхэ' },
  Sane: { en: 'Saône', ru: 'Сона' },
  Sapt: { en: 'Koshi', ru: 'Коси' },
  Chubut: { en: 'Chubut', ru: 'Чубут' },
  Peace: { en: 'Peace', ru: 'Пис' },
  Yuan: { en: 'Yuan', ru: 'Юаньцзян' },
  Zhem: { en: 'Emba', ru: 'Эмба' },
  Vrbas: { en: 'Vrbas', ru: 'Врбас' },
  Begna: { en: 'Begna', ru: 'Бегна' },
  Vindel: { en: 'Vindel', ru: 'Виндельэльвен' },
  Faxälven: { en: 'Faxälven', ru: 'Факсэльвен' },
  Tornelven: { en: 'Torne', ru: 'Турнеэльвен' },
  Çekerek: { en: 'Çekerek', ru: 'Чекерек' },
  Karasu: { en: 'Karasu', ru: 'Карасу' },
  Tohma: { en: 'Tohma', ru: 'Тохма' },
  Carsamba: { en: 'Çarşamba', ru: 'Чаршамба' },
  Filyos: { en: 'Filyos', ru: 'Фильос' },
  Myittha: { en: 'Myittha', ru: 'Мьита' },
  Pineios: { en: 'Pineios', ru: 'Пеней' },
  Moisie: { en: 'Moisie', ru: 'Муази' },
  Romaine: { en: 'Romaine', ru: 'Ромен' },
  Outardes: { en: 'Outardes', ru: 'Утард' },
  Patuca: { en: 'Patuca', ru: 'Патука' },
  Mitchell: { en: 'Mitchell', ru: 'Митчелл' },
  Candelaria: { en: 'Candelaria', ru: 'Канделария' },
  Lacantún: { en: 'Lacantún', ru: 'Лакантун' },
  Aguán: { en: 'Aguán', ru: 'Агуан' },
  Polochic: { en: 'Polochic', ru: 'Полочик' },
  Sixaola: { en: 'Sixaola', ru: 'Сиксаола' },
  Pasión: { en: 'Pasión', ru: 'Пасьон' },
  Culgoa: { en: 'Culgoa', ru: 'Калгоа' },
  Mattagami: { en: 'Mattagami', ru: 'Маттагами' },
  'Tonlé Sap': { en: 'Tonlé Sap', ru: 'Тонлесап' },
  'Stora Lule lv': { en: 'Stora Lule', ru: 'Стура-Лулеэльвен' },
  'Lilla Lule': { en: 'Lilla Lule', ru: 'Лилла-Лулеэльвен' },
  'Sredny Ergolyk': { en: 'Sredny Yegorlyk', ru: 'Средний Егорлык' },
  'Someșul Cald': { en: 'Someșul Cald', ru: 'Сомешул-Калд' },
  'Santo Domingo': { en: 'Santo Domingo', ru: 'Санто-Доминго' },
  'Derung-Nmai': { en: "N'Mai", ru: 'Нмай' },
};

export const REGIONS = {
  caucasus: {
    lon: 44,
    lat: 41.95,
    widthKm: 1200,
    W: 4096,
    H: 3072,
    z: 9,
    summits: 34,
    must: [['Mount Elbrus', 5642], ['Mount Kazbek', 5033], ['Mount Ararat', 5137], ['Shkhara', 5193], ['Dykh-Tau', 5205], ['Mount Aragats', 4090], ['Ushba', 4737], ['Mount Bazardüzü', 4466]],
  },
  europe: {
    lon: 17,
    lat: 53.2,
    widthKm: 5600,
    W: 4096,
    H: 3072,
    z: 7,
    summits: 36,
    must: [['Mont Blanc', 4806], ['Mulhacén', 3479], ['Aneto', 3404], ['Mount Etna', 3403], ['Musala', 2925], ['Mount Olympus', 2918], ['Galdhøpiggen', 2469], ['Gerlachovský štít', 2655], ['Kebnekaise', 2097], ['Ben Nevis', 1345], ['Hvannadalshnúkur', 2110], ['Triglav', 2864], ['Moldoveanu Peak', 2544], ['Mount Elbrus', 5642]],
  },
  mediterranean: {
    lon: 14.8,
    lat: 38.5,
    widthKm: 4400,
    W: 4096,
    H: 2048,
    z: 7,
    summits: 34,
    arms: [
      { of: 'Nile', name: 'Damietta Branch', en: 'Damietta', ru: 'Думьят' },
      { of: 'Nile', name: 'Rosetta Branch', en: 'Rosetta', ru: 'Рашид' },
    ],
    must: [['Mont Blanc', 4806], ['Mount Etna', 3403], ['Mulhacén', 3479], ['Jbel Toubkal', 4167], ['Mount Olympus', 2918], ['Mount Vesuvius', 1281], ['Corno Grande', 2912], ['Triglav', 2864], ['Musala', 2925], ['Uludağ', 2542], ["Qurnat as Sawda'", 3088], ['Aneto', 3404]],
    sinks: [[8.4, 33.8], [35.5, 31.6], [33.4, 38.8]],
    inflow: [
      { name: 'the Nile', at: [30.8, 28.3], q: 2500 },
      { name: 'the Danube', at: [18.2, 47.75], q: 2000 },
      { name: 'the Dnieper', at: [33.6, 46.75], q: 1500 },
      { name: 'the Dniester', at: [28.6, 47.8], q: 280 },
    ],
  },
  levant: {
    lon: 37,
    lat: 33,
    widthKm: 1600,
    W: 4096,
    H: 3072,
    z: 9,
    summits: 24,
    arms: [
      { of: 'Nile', name: 'Damietta Branch', en: 'Damietta', ru: 'Думьят' },
      { of: 'Nile', name: 'Rosetta Branch', en: 'Rosetta', ru: 'Рашид' },
    ],
    must: [['Mount Hermon', 2814], ["Qurnat as Sawda'", 3088], ['Mount Catherine', 2637], ['Mount Olympus', 1952]],
    sinks: [[35.5, 31.6], [33.4, 38.8]],
    inflow: [
      { name: 'the Nile', at: [30.84, 27.8], q: 2500 },
      { name: 'the Euphrates', at: [38.75, 37.95], q: 650 },
    ],
  },
  'central-asia': {
    lon: 67.5,
    lat: 43.5,
    widthKm: 3000,
    W: 4096,
    H: 3072,
    z: 8,
    summits: 34,
    must: [['Ismoil Somoni Peak', 7495], ['Jengish Chokusu', 7439], ['Khan Tengri', 7010], ['Belukha Mountain', 4506], ['Noshaq', 7492], ['Muztagh Ata', 7546]],
    sinks: [[59.5, 45.3], [60.5, 46.4], [75, 46.2], [77.2, 42.4], [69, 50.4], [81.7, 46.1], [57.4, 41.9], [61.9, 38.7], [60.3, 38.5], [67.6, 45.1], [70, 44.3], [66.6, 45.3], [63.8, 39.4], [64.2, 49], [87, 47.2]],
    inflow: [
      { name: 'the Ural', at: [51.4, 51.3], q: 280 },
      { name: 'the Amu Darya', at: [67, 37.25], q: 1400 },
      { name: 'the Syr Darya', at: [71.2, 40.85], q: 600 },
      { name: 'the Ili', at: [79.5, 43.85], q: 350 },
    ],
  },
  cis: {
    lon: 100,
    lat: 63,
    widthKm: 9400,
    W: 4096,
    H: 2560,
    z: 6,
    summits: 40,
    must: [['Mount Elbrus', 5642], ['Mount Kazbek', 5033], ['Mount Ararat', 5137], ['Mount Bazardüzü', 4466], ['Ismoil Somoni Peak', 7495], ['Lenin Peak', 7134], ['Jengish Chokusu', 7439], ['Talgar peak', 4979], ['Belukha Mountain', 4506], ['Monkh Saridag', 3491], ['Klyuchevskaya Sopka', 4754], ['Avachinsky', 2741], ['Peak Pobeda, Sakha', 3003], ['Pik BAM', 3073], ['Mount Kamen', 1701], ['Mount Narodnaya', 1895], ['Mount Yamantau', 1640], ['Hoverla', 2061], ['Roman-Kosh', 1545], ['Mount Lopatin', 1609], ['Tordoki Yani', 2090], ['Iskhodnaya', 1843], ['Gora Payer', 1472]],
    sinks: [[59.5, 45.3], [60.5, 46.4], [75, 46.2], [77.2, 42.4], [69, 50.4], [81.7, 46.1], [57.4, 41.9], [61.9, 38.7], [60.3, 38.5], [67.6, 45.1], [70, 44.3], [66.6, 45.3], [63.8, 39.4], [64.2, 49], [77.4, 54.8], [79.6, 52.9], [45.4, 37.6], [42.9, 38.6], [93, 50.3], [92.2, 48], [93.4, 49.2], [90.5, 40.2], [101.2, 42.3], [115.5, 46.8]],
    inflow: [
      { name: 'the Danube', at: [28.6, 45.35], q: 6400 },
      { name: 'the Huang He', at: [105.2, 37.5], q: 1000 },
      { name: 'the Amu Darya', at: [67, 37.25], q: 1400 },
      { name: 'the Syr Darya', at: [71.2, 40.85], q: 500 },
      { name: 'the Ili', at: [79.5, 43.85], q: 350 },
    ],
    courses: [
      { en: 'Kuban', ru: 'Кубань', line: 'Kuban', box: [37, 44.5, 42.2, 45.6] },
      // (Natural Earth's ends short of the sea, the sea here being lower)
      { name: 'the Ural', way: [[51.64, 47.93], [51.69, 47.53], [51.9, 47.29], [51.72, 46.94], [51.65, 46.7], [51.55, 46.4], [51.5, 46.1]] },
      { en: 'Selenga', ru: 'Селенга', line: 'Selenga', box: [101, 48.5, 108, 52.5] },
    ],
  },
  india: {
    lon: 80.5,
    lat: 21.5,
    widthKm: 3600,
    W: 3584,
    H: 3584,
    z: 8,
    summits: 34,
    must: [['Mount Everest', 8849], ['K2', 8611], ['Kangchenjunga', 8586], ['Nanga Parbat', 8126], ['Nanda Devi', 7816], ['Anamudi', 2695], ['Pidurutalagala', 2524], ['Hkakabo Razi', 5881]],
    sinks: [[61.5, 31.2]],
  },
  'east-asia': {
    lon: 115.5,
    lat: 35.5,
    widthKm: 6000,
    W: 4096,
    H: 3072,
    z: 7,
    summits: 36,
    must: [['Mount Everest', 8849], ['Mount Gongga', 7556], ['Mount Fuji', 3777], ['Yushan', 3952], ['Mount Paektu', 2744], ['Hallasan', 1950], ['Mount Tai', 1545]],
    sinks: [[90.5, 40.2], [100.2, 36.9], [93, 50.3], [92.2, 48], [101.2, 42.3], [87.3, 47.2], [115.5, 46.8]],
  },
  'southeast-asia': {
    lon: 117,
    lat: 8,
    widthKm: 5600,
    W: 4096,
    H: 3072,
    z: 7,
    summits: 36,
    must: [['Mount Kinabalu', 4095], ['Puncak Jaya', 4884], ['Mount Kerinci', 3805], ['Mount Apo', 2954], ['Fansipan', 3147], ['Semeru', 3676], ['Rinjani', 3726], ['Doi Inthanon', 2565]],
    inflow: [
      { name: 'the Mekong', at: [99.2, 26.3], q: 900 },
      { name: 'the Salween', at: [98.9, 26.3], q: 900 },
      { name: 'the Brahmaputra', at: [89.8, 25], q: 12000 },
      { name: 'the Ganges', at: [89.2, 24], q: 11000 },
    ],
  },
  oceania: {
    lon: 145,
    lat: -25,
    widthKm: 7400,
    W: 4096,
    H: 3072,
    z: 7,
    summits: 30,
    must: [['Mount Kosciuszko', 2228], ['Aoraki / Mount Cook', 3724], ['Mount Wilhelm', 4509], ['Mount Ruapehu', 2797], ['Puncak Jaya', 4884]],
    sinks: [[137.3, -28.5], [139.8, -30.7], [137.8, -31], [136, -31.8]],
  },
  africa: {
    lon: 17.5,
    lat: 2,
    widthKm: 8300,
    W: 3584,
    H: 3584,
    z: 6,
    summits: 34,
    arms: [
      { of: 'Nile', name: 'Damietta Branch', en: 'Damietta', ru: 'Думьят' },
      { of: 'Nile', name: 'Rosetta Branch', en: 'Rosetta', ru: 'Рашид' },
    ],
    must: [['Mount Kilimanjaro', 5895], ['Mount Kenya', 5199], ['Jbel Toubkal', 4167], ['Ras Dashen', 4533], ['Mount Cameroon', 4040], ['Thabana Ntlenyana', 3482], ['Emi Koussi', 3445], ['Maromokotro', 2876], ['Mount Tahat', 3003], ['Mount Stanley', 5109]],
    sinks: [[14.3, 13.2], [23, -19.8], [25.4, -20.7], [16.2, -18.8], [36.1, 3.6], [36, -2.4], [35.1, -3.6], [32.2, -7.9], [35.7, -15.3], [41.8, 11.2], [8.4, 33.8], [35.5, 31.6], [33.4, 38.8]],
  },
  'north-america': {
    lon: -98,
    lat: 48,
    widthKm: 9600,
    W: 4096,
    H: 3072,
    z: 6,
    summits: 36,
    shallow: true,
    must: [['Denali', 6190], ['Mount Logan', 5959], ['Mount Whitney', 4421], ['Mount Rainier', 4389], ['Mount Elbert', 4401], ['Mount Robson', 3954], ['Pico de Orizaba', 5636], ['Mount Mitchell', 2037]],
    sinks: [[-112.5, 41.1], [-119.6, 40], [-118.7, 38.7], [-115.9, 33.3], [-118.5, 39.8], [-113, 39], [-104, 26.5]],
  },
  'central-america': {
    lon: -79.5,
    lat: 17.5,
    widthKm: 4600,
    W: 4096,
    H: 2560,
    z: 7,
    summits: 30,
    must: [['Pico de Orizaba', 5636], ['Popocatépetl', 5393], ['Volcán Tajumulco', 4203], ['Cerro Chirripó', 3820], ['Pico Duarte', 3101], ['Blue Mountain Peak', 2256], ['Pico Bolívar', 4978]],
    inflow: [
      { name: 'the Mississippi', at: [-90.4, 29.95], q: 17000 },
      { name: 'the Magdalena', at: [-74.8, 5.4], q: 1500 },
      { name: 'the Orinoco', at: [-67.6, 5.8], q: 14000 },
      { name: 'the Rio Grande', at: [-100, 28.3], q: 90 },
    ],
  },
  'south-america': {
    lon: -60,
    lat: -21.5,
    widthKm: 5900,
    W: 3072,
    H: 4096,
    z: 7,
    summits: 36,
    must: [['Aconcagua', 6962], ['Ojos del Salado', 6893], ['Huascarán', 6768], ['Chimborazo', 6263], ['Pico Bolívar', 4978], ['Illimani', 6438], ['Pico da Bandeira', 2891], ['Mount Roraima', 2810], ['Nevado Sajama', 6542]],
    sinks: [[-67.5, -20.1], [-67.1, -18.8], [-68.1, -19.4], [-62.6, -30.7], [-64, -30]],
  },
};
