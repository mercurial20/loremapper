/*
 * Places a generated map must not show whole: outlines many people know at sight (islands,
 * peninsulas, bays, straits, deltas, great lakes). Each: the latitude and longitude of its middle,
 * degrees, and how far across it is, km. A piece of the real Earth that would hold one of them is
 * not taken (see `known` in earth.ts); what is left is the far greater part of the Earth's
 * shores, which nobody knows by their outline.
 *
 * The list is not the last word: a place that turns out to be known is added here.
 */
export const KNOWN_PLACES: readonly (readonly [lat: number, lon: number, acrossKm: number])[] = [
  // the Mediterranean and the Black Sea
  [37.6, 14.1, 290], // Sicily
  [40.1, 9.1, 270], // Sardinia
  [42.15, 9.1, 183], // Corsica
  [35.2, 24.9, 260], // Crete
  [35.05, 33.2, 225], // Cyprus
  [39.6, 2.95, 100], // Mallorca
  [39.95, 4.1, 50], // Menorca
  [39.0, 1.43, 45], // Ibiza
  [35.9, 14.4, 45], // Malta
  [36.2, 27.95, 80], // Rhodes
  [39.6, 19.85, 64], // Corfu
  [38.55, 23.85, 180], // Euboea
  [39.2, 26.3, 70], // Lesbos
  [38.4, 26.0, 52], // Chios
  [36.4, 25.43, 30], // Santorini
  [38.1, 20.6, 90], // Kefalonia and Zakynthos
  [37.6, 22.3, 220], // the Peloponnese
  [40.2, 23.7, 120], // Chalkidiki
  [37.8, 23.6, 100], // Attica and the Saronic Gulf
  [39.9, 16.9, 300], // the heel and toe of Italy
  [41.8, 15.95, 70], // Gargano
  [40.7, 14.2, 80], // the Bay of Naples
  [45.2, 12.4, 110], // Venice and the Po delta
  [45.2, 13.9, 90], // Istria
  [43.3, 16.5, 200], // the Dalmatian islands
  [42.8, 10.4, 80], // Elba and the Tuscan coast
  [36.0, -5.5, 150], // the Strait of Gibraltar
  [38.7, -9.2, 80], // the Tagus mouth
  [42.5, -8.9, 120], // the rias of Galicia
  [40.7, 0.8, 60], // the Ebro delta
  [33.8, 10.9, 100], // Djerba and the Gulf of Gabes
  [30.9, 31.6, 280], // the Nile delta and Suez
  [28.6, 34.0, 300], // Sinai
  [31.5, 35.5, 110], // the Dead Sea
  [45.3, 34.4, 320], // Crimea
  [40.75, 28.2, 300], // the Bosphorus and Marmara
  [40.3, 26.5, 110], // the Dardanelles
  [45.3, 36.7, 150], // Kerch and Taman
  [45.2, 29.5, 110], // the Danube delta
  [46.5, 32.0, 150], // the Dnieper liman
  [46.9, 38.5, 200], // the head of the Sea of Azov
  // the Atlantic's east, the North Sea and the Baltic
  [48.2, -3.0, 250], // Brittany
  [49.5, -1.5, 90], // the Cotentin
  [45.5, -1.0, 110], // the Gironde
  [51.6, 3.9, 120], // the Rhine delta
  [53.0, 5.3, 150], // the IJsselmeer and the Frisian isles
  [56.0, 9.3, 300], // Jutland
  [55.5, 11.75, 130], // Zealand
  [55.3, 10.4, 85], // Funen
  [55.13, 14.9, 40], // Bornholm
  [54.4, 13.4, 60], // Rügen
  [54.6, 18.8, 90], // Gdańsk Bay and Hel
  [55.2, 21.0, 120], // the Curonian Spit
  [57.7, 23.5, 200], // the Gulf of Riga
  [58.55, 22.6, 150], // Saaremaa and Hiiumaa
  [60.0, 29.0, 150], // the head of the Gulf of Finland
  [60.2, 20.0, 90], // Åland
  [59.4, 18.6, 120], // the Stockholm archipelago
  [57.5, 18.5, 125], // Gotland
  [56.7, 16.6, 140], // Öland
  [59.3, 10.6, 120], // the Oslofjord
  [61.0, 6.0, 300], // the fjords of western Norway
  [50.45, -4.7, 130], // Cornwall
  [52.3, -3.8, 200], // Wales
  [54.23, -4.55, 52], // the Isle of Man
  [50.68, -1.3, 40], // the Isle of Wight
  [53.28, -4.35, 40], // Anglesey
  [57.3, -6.25, 80], // Skye
  [57.8, -7.0, 200], // the Outer Hebrides
  [59.0, -3.0, 80], // Orkney
  [60.3, -1.3, 110], // Shetland
  [56.1, -3.0, 100], // the Firth of Forth
  [52.7, 0.8, 150], // the Wash and East Anglia
  [51.4, 0.9, 120], // the Thames estuary and Kent
  [55.6, -5.3, 120], // Kintyre, Arran and the Clyde
  [52.0, -10.0, 120], // the peninsulas of Kerry
  [54.7, -6.3, 150], // the north of Ireland
  [53.4, -9.5, 200], // the west of Ireland
  [65.7, -22.5, 200], // Iceland: the Westfjords
  [64.0, -21.5, 200], // Iceland: the south-west
  [28.27, -16.6, 85], // Tenerife
  [27.95, -15.6, 55], // Gran Canaria
  [28.7, -13.8, 180], // Lanzarote and Fuerteventura
  [28.7, -17.85, 45], // La Palma
  [32.75, -16.95, 57], // Madeira
  [37.8, -25.5, 64], // São Miguel
  [16.0, -24.0, 300], // Cape Verde
  [14.7, -17.4, 80], // Cap-Vert
  [3.5, 8.7, 70], // Bioko
  // the Caspian, the Gulf, the Indian Ocean
  [40.45, 49.9, 120], // Apsheron
  [41.3, 53.5, 200], // Kara-Bogaz-Gol
  [44.3, 51.5, 250], // Mangyshlak
  [46.0, 48.5, 150], // the Volga delta
  [25.6, 51.0, 200], // Qatar and Bahrain
  [26.2, 56.3, 150], // Musandam and Hormuz
  [12.5, 53.85, 132], // Socotra
  [11.8, 51.2, 200], // the Horn of Africa
  [12.3, 43.3, 150], // Bab-el-Mandeb
  [-5.7, 39.5, 150], // Zanzibar and Pemba
  [-34.1, 18.5, 100], // the Cape Peninsula
  [-20.25, 57.57, 61], // Mauritius
  [-21.13, 55.53, 63], // Réunion
  [7.8, 80.7, 430], // Sri Lanka
  [21.9, 70.9, 380], // Kathiawar
  [20.0, 72.6, 220], // the Gulf of Khambhat
  [22.2, 89.5, 300], // the Ganges delta
  [12.5, 92.8, 350], // the Andamans
  [8.1, 98.5, 100], // Phuket and Phang Nga
  [1.36, 103.82, 150], // Singapore
  [5.35, 100.3, 40], // Penang
  // east Asia and the islands
  [-8.37, 115.15, 145], // Bali
  [-8.6, 116.3, 80], // Lombok
  [0.8, 128.0, 330], // Halmahera
  [-2.0, 121.0, 500], // the middle of Sulawesi
  [19.2, 109.75, 290], // Hainan
  [20.8, 110.1, 130], // Leizhou
  [22.3, 113.9, 150], // the Pearl River delta
  [23.7, 121.0, 380], // Taiwan
  [31.3, 121.8, 200], // the Yangtze mouth
  [37.0, 121.5, 350], // Shandong
  [39.5, 122.5, 250], // Liaodong
  [33.38, 126.55, 73], // Jeju
  [34.5, 126.5, 200], // the islands of southern Korea
  [35.3, 139.7, 200], // Tokyo Bay, Boso and Izu
  [37.2, 137.0, 100], // Noto
  [33.9, 135.8, 200], // Kii
  [34.3, 134.0, 300], // the Seto Inland Sea
  [32.6, 130.9, 330], // Kyushu
  [42.2, 140.6, 200], // Hokkaido: the south-west
  [43.6, 144.6, 250], // Hokkaido: the east
  [38.0, 138.4, 60], // Sado
  [26.5, 127.95, 107], // Okinawa
  [34.4, 129.3, 70], // Tsushima
  [46.6, 142.8, 220], // the south of Sakhalin
  [51.8, 157.5, 300], // the south of Kamchatka
  [43.0, 132.0, 150], // Peter the Great Bay
  [14.6, 120.7, 120], // Manila Bay
  [9.8, 118.7, 430], // Palawan
  [10.0, 123.5, 300], // Cebu, Bohol and Negros
  [20.9, 107.2, 100], // Ha Long Bay
  [9.5, 105.5, 300], // the Mekong delta
  [13.3, 100.7, 150], // the head of the Gulf of Thailand
  // Oceania
  [-42.0, 146.6, 300], // Tasmania
  [-38.1, 144.9, 100], // Port Phillip
  [-25.5, 113.6, 250], // Shark Bay
  [-11.2, 142.4, 200], // Cape York
  [-35.8, 137.2, 145], // Kangaroo Island
  [-34.5, 137.4, 350], // Spencer Gulf and Yorke
  [-36.6, 174.6, 300], // Northland and Auckland
  [-41.2, 174.3, 200], // Cook Strait
  [-43.75, 172.9, 50], // Banks Peninsula
  [-45.5, 167.2, 200], // Fiordland
  [-21.3, 165.5, 400], // New Caledonia
  [-17.8, 178.0, 150], // Viti Levu
  [-17.65, -149.45, 60], // Tahiti
  [19.6, -155.5, 150], // Hawaii, the Big Island
  [20.8, -156.33, 77], // Maui
  [21.47, -157.97, 70], // Oahu
  [22.05, -159.5, 55], // Kauai
  [13.45, 144.78, 48], // Guam
  [-13.7, -172.2, 200], // Samoa
  [-0.8, -91.1, 130], // Isabela
  // the Americas
  [60.0, -150.5, 250], // Kenai
  [57.4, -153.5, 160], // Kodiak
  [49.6, -125.5, 460], // Vancouver Island
  [47.6, -122.8, 200], // Puget Sound
  [37.7, -122.3, 120], // San Francisco Bay
  [33.8, -119.0, 200], // the Channel Islands and Los Angeles
  [23.5, -110.0, 250], // the tip of Baja California
  [31.3, -114.5, 200], // the head of the Gulf of California
  [20.8, -87.3, 300], // the tip of Yucatán
  [25.9, -81.0, 300], // the south of Florida
  [27.8, -82.6, 100], // Tampa Bay
  [28.5, -80.6, 80], // Cape Canaveral
  [29.3, -89.6, 200], // the Mississippi delta
  [41.8, -70.2, 120], // Cape Cod
  [40.9, -72.8, 200], // Long Island
  [40.6, -74.05, 60], // New York harbour
  [38.3, -76.0, 300], // Chesapeake and Delmarva
  [35.4, -76.0, 200], // Pamlico Sound and Hatteras
  [45.0, -64.5, 400], // Nova Scotia and Fundy
  [46.2, -60.7, 175], // Cape Breton
  [46.4, -63.3, 224], // Prince Edward Island
  [48.8, -65.0, 200], // Gaspé
  [49.5, -63.0, 217], // Anticosti
  [47.3, -53.3, 150], // Avalon
  [21.9, -83.4, 300], // the west of Cuba
  [20.2, -74.8, 200], // the east of Cuba
  [18.15, -77.3, 235], // Jamaica
  [18.7, -73.2, 300], // the Gulf of Gonâve
  [19.2, -69.5, 100], // Samaná
  [18.22, -66.45, 180], // Puerto Rico
  [16.2, -61.55, 65], // Guadeloupe
  [14.65, -61.0, 70], // Martinique
  [15.42, -61.35, 47], // Dominica
  [13.9, -60.97, 44], // Saint Lucia
  [13.18, -59.55, 34], // Barbados
  [10.6, -61.1, 180], // Trinidad and Tobago
  [12.2, -69.0, 180], // Curaçao, Aruba and Bonaire
  [24.5, -78.0, 200], // Andros and New Providence
  [9.5, -84.6, 250], // Nicoya and Osa
  [9.1, -79.7, 150], // the Isthmus of Panama
  [9.8, -71.5, 250], // Lake Maracaibo
  [11.9, -70.6, 250], // Paraguaná and Guajira
  [-0.9, -50.0, 400], // the mouth of the Amazon
  [-22.9, -43.2, 100], // Guanabara Bay
  [-27.6, -48.5, 60], // Santa Catarina Island
  [-31.0, -51.3, 300], // Lagoa dos Patos
  [-34.8, -57.0, 300], // the Río de la Plata
  [-42.5, -64.0, 150], // Valdés
  [-54.0, -69.0, 450], // Tierra del Fuego
  [-42.6, -73.9, 190], // Chiloé
  [-51.8, -59.5, 250], // the Falklands
  // lakes and inland waters of known outline
  [53.5, 108.0, 650], // Baikal
  [-1.0, 33.0, 380], // Lake Victoria
  [-6.5, 29.6, 680], // Tanganyika
  [-12.0, 34.5, 580], // Lake Malawi
  [-15.8, -69.4, 200], // Titicaca
  [46.45, 6.55, 75], // Lake Geneva
  [47.6, 9.4, 65], // Lake Constance
  [45.8, 9.6, 180], // the lakes of Lombardy
  [46.85, 17.75, 80], // Balaton
  [60.8, 31.5, 220], // Ladoga
  [61.7, 35.5, 250], // Onega
  [58.9, 13.3, 150], // Vänern
  [58.3, 14.6, 130], // Vättern
  [41.2, -112.5, 130], // the Great Salt Lake
  [39.1, -120.03, 35], // Tahoe
  [11.6, -85.4, 180], // Lake Nicaragua
  [42.45, 77.3, 180], // Issyk-Kul
  [46.3, 74.5, 620], // Balkhash
  [45.0, 60.0, 450], // the Aral Sea
  [38.65, 42.9, 130], // Lake Van
  [37.7, 45.5, 150], // Lake Urmia
  [40.35, 45.35, 75], // Sevan
  [13.2, 14.3, 250], // Lake Chad
  [3.6, 36.1, 260], // Turkana
  [52.5, -97.8, 430], // Lake Winnipeg
  [66.0, -121.0, 330], // Great Bear Lake
  [61.7, -114.0, 480], // Great Slave Lake
  [35.3, 136.1, 65], // Biwa
  [2.6, 98.8, 100], // Toba
  [-38.8, 175.9, 45], // Taupō
];
