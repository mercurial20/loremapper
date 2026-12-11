// The regions of the real Earth there are maps of (see build-real-world.mjs): the rectangle of
// each, and what the build has to be told of it.
//
//   lon, lat    the rectangle's middle; widthKm its width; W, H its grid, cells
//   z           the zoom of the tiles its heights are taken from: a pixel about a cell or under
//   summits     how many summits are named, at most
//   must        summits it must have: an English name and the height it is known to have, metres;
//               one the land does not bear out stops the build
//   sinks       where rivers end inland (salt lakes and pans; those Natural Earth calls salt lakes need no telling)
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
  { q: 'Q870063', en: 'Hkakabo Razi', ru: 'Хкакабо Рази', lon: 97.535, lat: 28.3283, m: 5881 },
];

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
