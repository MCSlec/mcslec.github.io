/* ======================================================================
   gm-matcher.js — rapprochement « identification IA » → « entrée catalogue »
   ----------------------------------------------------------------------
   POURQUOI CE MODULE EXISTE

   `matchCatalog()` vivait dans index.html et confondait trois grandeurs
   dans un seul nombre :

     · ce que l'IA croit avoir vu           (aiConfidence)
     · à quel point ce texte ressemble à
       une entrée du catalogue              (catalogScore)
     · la confiance qu'on affiche à
       l'utilisateur                        (finalConfidence)

   Les mélanger empêche de répondre à la seule question qui compte au
   moment de la capture : « est-ce que je propose cette voiture, ou est-ce
   que je demande à l'utilisateur de choisir ? » Une IA très sûre d'un
   modèle absent du catalogue produisait le même score qu'une IA hésitante
   sur un modèle parfaitement reconnu — deux situations qui appellent des
   réponses opposées.

   Le module sépare donc les trois, et y ajoute la grandeur qui manquait :
   la MARGE entre le premier et le deuxième candidat. C'est elle, et non la
   confiance absolue, qui dit si le choix est tranché. Deux candidats à 0,70
   et 0,69 sont un cas AMBIGU même si les deux scores sont élevés.

   PRINCIPE CARDINAL : on ne force jamais une correspondance.
   Le statut AUCUNE_CORRESPONDANCE_SURE est un résultat normal, pas un
   échec — une voiture hors catalogue DOIT le produire. Un matcher qui
   renvoie toujours quelque chose transforme chaque voiture inconnue en
   faux positif silencieux, et l'utilisateur collectionne une voiture qu'il
   n'a pas vue.

   AUCUNE DÉPENDANCE, AUCUN ÉTAT GLOBAL
   Le catalogue est INJECTÉ en paramètre, jamais lu depuis une variable
   globale. C'est ce qui rend le module testable hors navigateur
   (`node banc-matcher.js`) et indépendant de l'ordre de chargement.
   ====================================================================== */
(function (global) {
  'use strict';

  const VERSION_MATCHER = '1.5.0';

  /* --------------------------------------------------------------------
     SEUILS — réglables, mais chacun a une raison d'être
     --------------------------------------------------------------------
     Tout changement ici doit être passé au banc (`node banc-matcher.js`) :
     resserrer améliore toujours un cas et en casse silencieusement un autre. */
  const SEUILS = {
    /* En deçà, la ressemblance textuelle est du bruit. Valeur reprise du
       seuil historique de matchCatalog() pour ne pas changer la sensibilité
       du jour au lendemain. */
    retenu: 0.32,
    /* Confiance finale minimale pour oser proposer une voiture d'office. */
    sur: 0.55,
    /* En dessous de cette marge, le premier candidat ne se distingue pas
       assez du deuxième : on montre les deux plutôt que de trancher à la
       place de l'utilisateur. */
    marge: 0.08,
    /* Nombre de candidats renvoyés au maximum. */
    limite: 3
  };

  /* --------------------------------------------------------------------
     ALIAS DE MARQUE
     --------------------------------------------------------------------
     L'IA rend du texte libre : elle écrit « VW », « Mercedes », « Chevy »
     là où le catalogue dit « Volkswagen », « Mercedes-Benz », « Chevrolet ».
     Sans normalisation, la similarité de marque s'effondre et entraîne tout
     le score avec elle.

     Liste volontairement COURTE et vérifiable : on ne met ici que des
     équivalences qu'un humain confirmerait sans hésiter. Un alias douteux
     fabrique des faux positifs, ce que ce module existe justement pour
     éviter. */
  const ALIAS_MARQUE = {
    'vw': 'volkswagen',
    'merc': 'mercedes benz',
    'mercedes': 'mercedes benz',
    'mercedes amg': 'mercedes benz',
    'amg': 'mercedes benz',
    'chevy': 'chevrolet',
    'bimmer': 'bmw',
    'beemer': 'bmw',
    'alfa': 'alfa romeo',
    'landrover': 'land rover',
    'range rover': 'land rover',
    'rolls royce': 'rolls royce',
    'vauxhall': 'opel',
    'lambo': 'lamborghini',
    'porshe': 'porsche',
    'porsch': 'porsche',
    'citroen': 'citroen',
    'ds automobiles': 'ds',
    'gm': 'general motors',
    'seat cupra': 'cupra',
    'mini cooper': 'mini',
    'alpine renault': 'alpine',
    'renault alpine': 'alpine',
    'volkswagen utilitaires': 'volkswagen',
    'lynk': 'lynk co', 'lynkco': 'lynk co', 'lynk and co': 'lynk co',
    'kgm': 'ssangyong', 'kg mobility': 'ssangyong',     // le nouveau nom de SsangYong depuis 2023
    'mia': 'mia electric', 'yugo': 'zastava', 'legends': 'us legend cars', 'legend cars': 'us legend cars', 'legends cars': 'us legend cars', 'us legend': 'us legend cars', 'norma auto concept': 'norma', 'sauber mercedes': 'sauber', 'mercedes maybach': 'mercedes benz'
  };

  /* --------------------------------------------------------------------
     AUTRES NOMS (25/12) — la même voiture, appelée autrement
     --------------------------------------------------------------------
     L'IA rend le nom de la rue, ou celui d'un autre pays : « T6 », « Multivan », « 500C », « DS3 », « Kalos ». Le
     catalogue n'en connaît qu'un par voiture, ou deux collés ensemble (« Expert / Traveller »). Mesuré sur 678 réponses
     plausibles, 123 se perdaient ainsi.

     Même exigence que les alias de marque : uniquement des noms qu'un humain confirmerait sans hésiter, et qui désignent
     la voiture DE LA FICHE. « Saxo » n'est pas un autre nom de la Saxo VTS. « Marque|Nom » quand la marque change aussi.
     Contrôlé par `banc-matcher.js` : chaque nom doit mener à sa voiture, chaque id doit exister, et toute fiche au nom
     double (« A / B ») doit avoir sa ligne ici. */
  const AUTRES_NOMS = {
    /* Point 38, fin (v20.243.0) : les anciennes que l'on nomme par leur version (« 280 SE », « 122 S », « 2107 »). */
    'mercedes-w116': ['W116', 'V116', '350 SE', '350 SEL', '450 SE', '450 SEL', '280 S (W116)', '280 SE (W116)', '280 SEL (W116)'],
    'mercedes-w126': ['W126', 'V126', '260 SE', '380 SE', '380 SEL', '420 SE', '420 SEL', '500 SE', '500 SEL', '560 SE', '560 SEL', '280 S (W126)', '280 SE (W126)', '280 SEL (W126)', '300 SE (W126)', '300 SEL (W126)'],
    'mercedes-ailettes': ['W110', 'W111', 'W112', 'Heckflosse', 'Fintail', '220 SEb', '230 S', '200 (W110)', '200 D (W110)', '230 (W110)', '220 (W111)', '220 S (W111)', '220 SE (W111)', '300 SE (W112)'],
    'mercedes-w123': ['Classe E (W123)', 'C123', 'S123', '230 C', '230 T', '240 TD', '300 CD', '200 (W123)', '200 D (W123)', '200 T (W123)', '220 D (W123)', '230 (W123)', '230 E (W123)', '230 CE (W123)', '230 TE (W123)', '240 D (W123)', '250 (W123)', '280 (W123)', '280 C (W123)', '280 CE (W123)', '280 E (W123)', '280 TE (W123)', '300 D (W123)', '300 TD (W123)'],
    'mercedes-sl': ['R107', 'R129', 'R230', 'R231', 'R232', '300 SL-24', '280 SL (R107)', 'SL (R107)', 'SL (R129)', 'SL (R230)', 'SL (R231)', 'SL 280', 'SL 320', 'SL 600'],
    'mercedes-190sl': ['W121'], 'mercedes-600': ['600 Pullman', 'W100'], 'bmw-neue-klasse': ['1500', '1600', '1800', '1800 ti', '2000', '2000 ti', '2000 tii', 'Neue Klasse'],
    'bmw-e3': ['2500', '2800', '3.0 S', '3.0 Si', '3.0 L', '3.3 L', '3.3 Li', 'E3'], 'bmw-2000-cs': ['2000 C', '2000 CS', '2000 CA'], 'bmw-600': ['Isetta 600'],
    'bmw-serie7': ['E23', 'E32', 'E38'], 'bmw-i3': ['i3s'], 'bmw-isetta': ['Isetta 250', 'Isetta 300'], 'audi-a3': ['A3 e-tron', 'A3 Sportback e-tron'], 'audi-80': ['80 GTE'],
    'audi-f103': ['60', '72', '75', 'Super 90', 'F103'], 'audi-coupe-b2': ['Coupé GT', 'Coupé GT 5E', 'Coupé GT 5S'],
    'porsche-356': ['356 A', '356 B', '356 C', '356 Carrera', '356 Speedster'], 'porsche-912': ['912 E'], 'porsche-924': ['924 Carrera GT', '924 Turbo', '924 S'], 'vw-passat': ['Passat GTE'],
    'vw-passat-classique': ['Passat B1', 'Passat B2', 'Passat B3', 'Passat B4'], 'peugeot-d4': ['D3', 'D4', 'D4 A', 'D4 B'], 'peugeot-309-gti16': ['309 GTI'],
    'renault-dauphine': ['Ondine', 'Dauphine Gordini'], 'renault-fregate': ['Domaine', 'Frégate Domaine'], 'renault-juvaquatre': ['Dauphinoise'],
    'renault-goelette': ['Goélette', 'Voltigeur', '1000 kg'], 'renault-colorale': ['Prairie', 'Savane', 'Colorale Prairie'], 'citroen-cx': ['CX 2000'], 'citroen-b14': ['B2', 'B12', 'B14'],
    'ford-ka': ['SportKa'], 'ford-gran-torino': ['Torino'], 'ford-mustang-classic': ['Mustang 302', 'Mustang 289', 'Mustang 390 GT', 'Mustang GT 390'], 'ford-zephyr': ['Zephyr', 'Zodiac'],
    'ford-taunus-17m': ['17M', '20M', '26M', 'Taunus 17M', 'Taunus 20M', 'Taunus 26M'], 'ford-taunus-12m': ['12M', '15M', 'Taunus 12M', 'Taunus 15M'],
    'fiat-124': ['124 Sport Coupé', '124 Coupé', '124 Special', '124 ST'], 'fiat-ritmo': ['Ritmo 130 TC', 'Ritmo Abarth', 'Ritmo 125 TC', 'Abarth|Ritmo', 'Abarth|Ritmo 130 TC'],
    'fiat-tipo': ['Tipo 16V', 'Tipo Sedicivalvole'], 'fiat-1300-1500': ['1300', '1500'], 'fiat-2300': ['1800', '2100', '2300'], 'fiat-2300-s-coupe': ['2300 S'],
    'fiat-balilla': ['Balilla', '508'], 'simca-aronde': ['Plein Ciel', 'Océane', 'P60'], 'matra-rancho': ['Simca|Rancho', 'Talbot|Rancho'],
    'matra-bagheera': ['Simca|Bagheera', 'Talbot|Bagheera'], 'matra-murena': ['Talbot|Murena'], 'matra-530': ['M530', 'M 530'], 'simca-5': ['5', '6'], 'simca-8': ['8 1200', '8 Sport'],
    'chrysler-180': ['160', '180', '2 Litres', 'Simca|180', 'Talbot|180'], 'dodge-viper': ['Chrysler|Viper'],
    'austin-1100-1300': ['1100', '1300', 'Morris|1100', 'Morris|1300', 'MG|1100', 'MG|1300', 'Wolseley|1100', 'Wolseley|1300', 'Riley|Kestrel'],
    'austin-1800': ['1800', '2200', 'Morris|1800', 'Morris|2200', 'Wolseley|18/85'], 'austin-maestro': ['MG|Maestro', 'MG|Maestro Turbo'], 'austin-montego': ['MG|Montego', 'MG|Montego Turbo'],
    'austin-a35': ['A30', 'A35'], 'austin-cambridge': ['A55', 'A60', 'Cambridge', 'Morris|Oxford', 'Wolseley|15/60', 'Wolseley|16/60', 'Riley|4/68', 'Riley|4/72'],
    'austin-fx4': ['London Taxi', 'Black Cab', 'Taxi londonien', 'Fairway'], 'lti-tx': ['TX1', 'TXII', 'TX2', 'TX4', 'London Taxi|TX1', 'London Taxi|TX4'], 'levc-tx': ['TX5'],
    'austin-healey-3000': ['Austin|Healey 3000', 'BJ8', 'BJ7', '100-6'], 'triumph-2000': ['2000', '2500', '2500 PI', '2.5 PI', '2500 TC', '2500 S'],
    'jaguar-ss100': ['SS100', 'SS|100', 'SS|Jaguar 100'], 'jaguar-mark-vii': ['Mk VII', 'Mk VIII', 'Mk IX', 'Mark VII', 'Mark VIII', 'Mark IX'], 'daimler-v8-250': ['V8 250', '2.5 V8', 'V8'],
    'daimler-sp250': ['Dart', 'SP 250'], 'mg-magnette': ['Magnette', 'Magnette ZA', 'Magnette ZB'], 'mg-xpower-sv': ['SV', 'SV-R'], 'rover-600': ['620', '618', '620 ti', '623'],
    'sunbeam-rapier': ['Rapier H120', 'Rapier Fastback'], 'hillman-imp': ['Sunbeam|Stiletto', 'Sunbeam|Imp', 'Sunbeam|Imp Sport', 'Singer|Chamois'], 'riley-rm': ['RMA', 'RMB'],
    'jensen-interceptor': ['FF', 'Interceptor FF'], 'jensen-healey': ['Jensen-Healey'], 'bentley-3-litre': ['3-Litre'], 'heinkel-kabine': ['Trojan|200', 'Heinkel|Trojan'],
    'messerschmitt-tg500': ['Tiger', 'FMR|TG500', 'TG 500'], 'glas-1300-gt': ['1300 GT', '1700 GT', 'BMW|1600 GT', 'BMW-Glas|1600 GT'], 'austin-seven': ['7'],
    'austin-princess': ['Princess', 'Ambassador'], 'alfa-gtv-916': ['GTV 2.0 TS', 'GTV 3.0 V6'], 'alfa-33-stradale-og': ['33 Stradale'], 'alfa-33-stradale': ['33 Stradale'],
    'alfa-1900': ['1900 Super', '1900 Sprint', '1900 TI'], 'lancia-delta-1979': ['Delta HF'], 'lancia-ypsilon': ['Y'], 'lancia-beta-montecarlo': ['Monte-Carlo', 'Montecarlo'],
    'volvo-p1800': ['1800', '1800 S', '1800 E', '1800 ES', 'P1800 S', 'P1800 E', 'P1800 ES'], 'volvo-amazon': ['120', '121', '122', '122 S', '123 GT', 'P120'], 'volvo-850': ['854', '855'],
    'volvo-duett': ['Duett', 'P210', 'PV445'], 'volvo-laplander': ['Laplander', 'C202'], 'saab-sonett': ['Sonett II', 'Sonett III'], 'datsun-280zx': ['Nissan|280ZX', '280 ZX'],
    'datsun-cherry': ['100A', '120A', 'Cherry'], 'datsun-120y': ['120Y', '140Y', 'Sunny'], 'datsun-510': ['510', '1600', 'Bluebird', '1600 SSS'],
    'toyota-celica-supra': ['Supra A60', 'Celica Supra'], 'toyota-celica-gt4': ['Celica GT4', 'Celica GT-4'], 'lexus-is': ['Toyota|Altezza'], 'lexus-rx': ['Toyota|Harrier'],
    'honda-crx': ['CRX VTEC', 'CRX'], 'honda-civic-vti': ['Civic VTi'], 'honda-s800': ['S500', 'S600'], 'nissan-juke-nismo': ['Juke RS'], 'mitsubishi-3000gt': ['GTO'],
    'subaru-libero': ['Domingo', 'Sumo'], 'mazda-serie-b': ['B2200', 'B2600', 'Série B', 'B-Series'], 'lada-niva': ['4x4'], 'lada-110': ['110', '111', '112', 'Priora'],
    'lada-granta': ['Granta', 'Kalina'], 'skoda-favorit': ['Forman'], 'tatra-t87': ['87'], 'tatra-603': ['T603'], 'tatra-613': ['T613'], 'trabant-601': ['Tramp'],
    'trabant-p50': ['P50', '500', '600'], 'moskvitch-412': ['408', '412'], 'gaz-pobeda': ['M20', 'Pobeda', 'Pobieda'], 'zaz-968': ['965', '966', '968'],
    'zastava-101': ['101', '1100', 'Skala'], 'plymouth-barracuda': ['Cuda', 'Hemi Cuda'], 'plymouth-gtx': ['Belvedere', 'Satellite', 'GTX'], 'ram-1500': ['Dodge|Ram 1500'],
    'mercury-cougar-67': ['Cougar XR-7'], 'studebaker-hawk': ['Golden Hawk', 'Silver Hawk', 'Gran Turismo Hawk'], 'cadillac-eldorado-59': ['Eldorado Biarritz'],
    'cadillac-series-62': ['62', 'Sixty-Two'], 'chevrolet-belair': ['Nomad', 'Bel Air Nomad'], 'chevrolet-impala-64': ['Impala SS'],
    'chevrolet-styleline': ['Fleetline', 'Styleline', 'Fleetmaster', 'Stylemaster'], 'oldsmobile-88': ['Rocket 88', 'Super 88', 'Delta 88'],
    'pontiac-trans-sport': ['Chevrolet|Trans Sport', 'Oldsmobile|Silhouette'], 'pontiac-tempest': ['LeMans', 'Le Mans', 'Tempest'], 'mercury-comet': ['Comet', 'Cyclone'],
    'buick-grand-national': ['Regal', 'Grand National'], 'buick-gs': ['Skylark', 'GS', 'Gran Sport'], 'buick-electra': ['Electra', 'Electra 225', 'LeSabre'],
    'nash-metropolitan': ['Austin|Metropolitan', 'Hudson|Metropolitan'], 'dodge-wc': ['WC51', 'WC52', 'WC-51', 'WC-52'],
    'lincoln-mark-iv': ['Mark III', 'Mark IV', 'Mark V', 'Continental Mark III', 'Continental Mark IV', 'Continental Mark V'], 'lincoln-mark-ii': ['Mark II'], 'chrysler-lebaron': ['Le Baron'],
    'chrysler-vision': ['Eagle|Vision'], 'chrysler-saratoga': ['Dodge|Spirit'], 'panhard-dyna-x': ['Dyna', 'Dyna X', 'Dyna Junior', 'Junior'], 'panhard-dyna-z': ['Dyna'],
    'alpine-a108': ['A106', 'A108'], 'landrover-rangerover': ['Range Rover Classic'], 'bugatti-royale': ['Royale', 'Type 41'], 'delage-d8': ['D8 S', 'D8-120'],
    'hispano-suiza-h6': ['H6', 'H6B', 'H6C'], 'facel-vega-fvs': ['FV', 'FVS', 'FV3'], 'facel-vega-facellia': ['Facellia', 'Facel III', 'Facel 6'],
    'talbot-lago-t26': ['T26', 'T26 Grand Sport', 'T26 Record', 'Record', 'Grand Sport', 'Talbot|T26', 'Talbot|Lago T26'], 'hotchkiss-anjou': ['13-50 Anjou', '20-50 Anjou', '20-50', '13-50'],
    'amilcar-cgss': ['CGS', 'CGSS'], 'salmson-2300-s': ['2300S'], 'db-hbr-5': ['HBR', 'HBR5', 'Panhard|DB HBR 5'], 'auto-union-1000': ['1000 SP', '1000 S', '1000', 'DKW|1000 SP'],
    'nsu-wankel-spider': ['Wankelspider', 'Spider'], 'bond-bug': ['Reliant|Bug'], 'austin-maxi': ['Maxi 1750'], 'amc-eagle': ['Eagle Wagon'],
    'dodge-ram': ['Ram', 'Ram 1500', 'Ram 2500', 'Ram SRT-10'], 'lancia-037': ['Rally 037'], 'peugeot-j7': ['J7', 'J9'], 'audi-a6': ['A6 C4', 'A6 C5', 'A6 C6', 'A6 C7', 'A6 C8'],
    'opel-corsa-a': ['Vauxhall|Nova', 'Vauxhall|Nova GTE'], 'opel-lotus-omega': ['Vauxhall|Lotus Carlton', 'Lotus|Carlton', 'Lotus|Omega'], 'opel-kadett-gsi': ['Vauxhall|Astra GTE'],
    'opel-ascona': ['Vauxhall|Cavalier'], 'opel-vectra': ['Vauxhall|Cavalier'], 'opel-omega': ['Vauxhall|Carlton'], 'opel-rekord': ['Vauxhall|Carlton'],
    'bentley-r-type': ['R-Type', 'R-Type Continental', 'R Type Continental Fastback'],
    /* Point 38, fin (v20.242.0). Les supercars d'abord : « 458 Spider », « 296 GTS » ou « DBX707 » restaient des pistes, alors que la voiture a sa fiche. */
    'ferrari-360': ['360', '360 Spider', '360 F1'], 'ferrari-f430': ['430', 'F430 Spider', '430 Spider', 'F430 F1'], 'ferrari-458': ['458', '458 Spider'], 'ferrari-488': ['488', '488 Spider', '488 GTS'], 'ferrari-f8': ['F8', 'F8 Spider', 'F8 Tributo Spider'], 'ferrari-296': ['296', '296 GTS', '296 GTB Assetto Fiorano'],
    'ferrari-812': ['812', '812 GTS'], 'ferrari-sf90': ['SF90', 'SF90 Spider', 'SF90 Assetto Fiorano'], 'ferrari-f12': ['F12'], 'ferrari-599': ['599', '599 Fiorano', '599 GTB Fiorano', '599 HGTE'], 'ferrari-550': ['550', '550 Barchetta'], 'ferrari-f355': ['355', '355 GTS', '355 GTB', '355 Berlinetta', '355 Spider', 'F355 GTS', 'F355 GTB'],
    'ferrari-512bb': ['512 BBi', '512BB', 'BB 512', '512 BBi Boxer'], 'ferrari-849-testarossa': ['849', '849 Testarossa Spider'], 'ferrari-296-speciale': ['296 Speciale A', '296 GTB Speciale'], 'ferrari-sf90-xx': ['SF90 XX Stradale', 'SF90 XX Spider'], 'ferrari-amalfi': ['Amalfi Spider'], 'ferrari-fxx': ['FXX Evoluzione'], 'ferrari-fxx-k': ['FXX-K', 'FXXK', 'FXX-K Evo', 'FXX K Evo'],
    'ferrari-330-gtc': ['330 GTC', '330 GTS'], 'ferrari-250-gte': ['250 GTE', '250 GT/E', '250 GTE 2+2'], 'ferrari-365-gtc4': ['365 GTC4'],
    'mclaren-gt': ['GTS'], 'mclaren-570s': ['540C', '570GT', '570S Spider'], 'mclaren-12c': ['12C', '12C Spider', 'MP4-12C Spider'], 'mclaren-650s': ['650S Spider', '650 S'], 'mclaren-675lt': ['675LT Spider', '675 LT'], 'mclaren-600lt': ['600LT Spider', '600 LT'], 'mclaren-620r': ['620 R'],
    'lambo-350-gt': ['350GT'], 'lambo-400-gt': ['400 GT', '400GT'], 'lambo-islero': ['Islero S', 'Islero 400 GT'], 'lambo-jarama': ['Jarama S', 'Jarama 400 GT'], 'lambo-countach-lpi800': ['Countach LPI 800', 'Countach 2022'],
    'aston-dbx': ['DBX707', 'DBX 707', 'DBX S'], 'aston-db7': ['DB7 Vantage', 'DB7 V12 Vantage', 'DB7 GT', 'DB7 Volante'], 'aston-dbs': ['DBS Superleggera', 'DBS Volante', 'DBS 770 Ultimate', 'DBS Superleggera Volante'], 'aston-dbs-1967': ['DBS', 'DBS V8', 'DBS Vantage 1967'], 'aston-dbs-2007': ['DBS', 'DBS V12', 'DBS Carbon Edition'], 'aston-lagonda': ['Lagonda V8'], 'aston-virage': ['Virage', 'Virage Volante'],
    'bentley-continental': ['Continental GTC', 'Continental GTC V8', 'Continental GTC Speed', 'Continental Supersports'], 'bentley-azure': ['Azure T', 'Azure II'], 'bentley-brooklands': ['Brooklands', 'Brooklands Coupé'], 'bentley-continental-r': ['Continental R', 'Continental T', 'Continental R Mulliner', 'Continental SC'], 'bentley-s': ['S1', 'S2', 'S3', 'S1 Continental', 'S2 Continental', 'S3 Continental'],
    'maybach-57-62': ['57', '62', '57 S', '62 S', '57S', '62S', 'Landaulet', 'Mercedes-Benz|Maybach 57', 'Mercedes-Benz|Maybach 62'], 'mercedes-slr': ['SLR', 'SLR Roadster', 'SLR 722'], 'mercedes-gls': ['Maybach GLS 600', 'Maybach|GLS 600'],
    'bmw-850csi': ['850 CSi', '850i', '850 i', '850 Ci', '850Ci', '840 Ci', '840Ci', 'E31', 'Série 8 E31'], 'bmw-635csi': ['635CSi', 'M635 CSi', 'M635CSi', '628 CSi', '630 CSi', '633 CSi', 'E24', 'M6 E24', '630 CS'], 'bmw-m3-csl': ['M3 CSL'], 'bmw-serie3': ['E21', 'E30', 'E36', 'E46', 'E90', 'E91', 'E92', 'E93', 'F30', 'F31', 'G20', 'G21', '330i (E46)', '330i (E90)'], 'bmw-serie5': ['E28', 'E34', 'E39', 'E60', 'E61', 'G30', 'G31', 'E12', '540i (E39)', '540i (E34)'],
    'audi-tt': ['TTS', 'TT Coupé', 'TT Roadster', 'TTS Coupé', 'TTS Roadster', 'TT Quattro Sport'], 'nissan-gtr': ['GT-R', 'GTR', 'GTR R35', 'R35', 'R35 GT-R', 'GT-R R35'], 'nissan-skyline-r34': ['R34 GT-R', 'GT-R R34', 'Skyline R34 GT-R'], 'nissan-skyline-r33': ['R33 GT-R', 'GT-R R33', 'Skyline R33 GT-R'], 'nissan-skyline-r32': ['R32 GT-R', 'GT-R R32', 'Skyline R32 GT-R'],
    'mazda-mx5': ['Miata', 'MX-5 Miata', 'Eunos Roadster'], 'honda-nsx-na1': ['NSX-R', 'NSX Type R', 'NSX-T', 'Acura|NSX NA1'],
    'chevrolet-corvette-c8': ['Corvette E-Ray', 'E-Ray', 'Corvette ZR1', 'Corvette C8 ZR1', 'Corvette ZR1X'], 'chevrolet-corvette-c7': ['Corvette C7 Grand Sport', 'Corvette ZR1', 'Corvette C7 ZR1'], 'chevrolet-corvette-c6': ['Corvette C6 Grand Sport', 'Corvette ZR1', 'Corvette C6 ZR1'], 'chevrolet-c4-zr1': ['Corvette C4 ZR-1', 'Corvette C4 ZR1'], 'chevrolet-corvette-z06': ['Corvette C5 Z06', 'Corvette C6 Z06', 'Corvette C7 Z06', 'Corvette C8 Z06'],
    'dodge-challenger': ['Challenger SRT', 'Challenger SRT8', 'Challenger SRT 392', 'Challenger R/T', 'Challenger SXT', 'Challenger T/A'], 'dodge-hellcat': ['Challenger SRT Hellcat', 'Challenger SRT Hellcat Redeye', 'Challenger Hellcat Redeye'], 'dodge-charger-daytona-69': ['Charger Daytona'], 'dodge-demon': ['Demon', 'Challenger Demon', 'Challenger SRT Demon', 'Challenger SRT Demon 170'], 'dodge-charger-moderne': ['Charger SRT Hellcat', 'Charger Hellcat', 'Charger SRT8', 'Charger SRT', 'Charger SRT 392'], 'dodge-charger-2024': ['Charger Daytona', 'Charger EV', 'Charger Sixpack', 'Charger Daytona Scat Pack', 'Charger Scat Pack Daytona'], 'ram-trx': ['TRX'],
    'ford-mustang-gtd': ['GTD'], 'renault-megane-rs': ['Mégane RS Trophy', 'Mégane R.S. Trophy', 'Mégane RS 300 Trophy'], 'citroen-type-h': ['HY', 'Type HY', 'H', 'Tub HY', 'HZ'], 'jaguar-xf': ['XFR', 'XFR-S'], 'jaguar-mk2': ['Mark 2', 'Mark II', 'Mk II', 'Mk2 3.8', 'Mk2 3.4', 'Mark 2 3.8', '240', '340'], 'opel-manta': ['Manta GT/E', 'Manta GTE', 'Manta GSi', 'Manta A', 'Manta B'],
    'maserati-granturismo': ['GranCabrio', 'GranCabrio Folgore', 'GranCabrio Sport', 'GranCabrio MC', 'GranTurismo Folgore'], 'maserati-mc20': ['MCPURA', 'MCPURA Cielo', 'MC20 Cielo'], 'maserati-biturbo': ['222', '228', '420', '425', '430'], 'maserati-gt2-stradale': ['MC20 GT2 Stradale'], 'maserati-ghibli-1992': ['Ghibli II', 'Ghibli Cup', 'Ghibli GT', 'Ghibli 2.8', 'AM336'], 'maserati-indy': ['Indy 4200', 'Indy 4700', 'Indy 4900'], 'maserati-mistral': ['Mistral Spyder', 'Mistral 3700', 'Mistral 4000'],
    'alfa-8c': ['8C Spider'], 'alfa-sz': ['RZ'], 'alfa-giulia-gtam': ['Giulia GTA', 'Giulia GTA 2021'], 'alfa-2600': ['2600 Sprint', '2600 Spider', '2600 SZ', '2600 Berlina'], 'alfa-junior-zagato': ['GT Junior Zagato', 'GT 1300 Junior Zagato', '1300 Junior Zagato', '1600 Junior Zagato', 'Junior Z'], 'alfa-sprint': ['Sprint', 'Alfasud Sprint', 'Sprint Veloce', 'Alfasud Sprint Veloce', 'Sprint QV', 'Sprint Quadrifoglio Verde'], 'alfa-6': ['6', 'Alfa 6 2.5'], 'alfa-1750-berlina': ['1750', '1750 Berlina', '2000 Berlina'],
    'bugatti-type35': ['Type 35A', 'Type 35B', 'Type 35C', 'Type 35T'], 'bugatti-type57': ['Type 57C', 'Type 57S', 'Type 57SC', 'Type 57SC Atlantic', 'Type 57 Atalante', 'Type 57 Ventoux', 'Atlantic'], 'bugatti-mistral': ['Mistral'], 'koenigsegg-ccx': ['CCX', 'CCR', 'CCXR', 'CCX Edition', 'CCXR Edition', 'CCXR Trevita'], 'rimac-nevera': ['C_Two', 'C Two'],
    'lexus-lc500': ['LC 500h', 'LC 500 Cabriolet', 'LC'], 'caterham-seven': ['7', 'Super Seven', 'Seven 7'], 'wiesmann-gt': ['MF4', 'MF5', 'GT MF4', 'MF4-S', 'GT MF4-S'], 'shelby-cobra': ['Cobra'], 'venturi-atlantique': ['Atlantique 260', 'Atlantique 300', '300 Atlantique', '300 Biturbo'],
    'noble-m12': ['M12', 'M400', 'M12 GTO', 'M12 GTO-3', 'M12 GTO-3R'], 'gordonmurray-t33': ['T33', 'T 33', 'T.33 Spider'], 'secma-f16': ['F 16', 'F16 Turbo'], 'lotus-2-eleven': ['2 Eleven'], 'lotus-3-eleven': ['3 Eleven', '3-Eleven 430'], 'lotus-elan-m100': ['Elan M100', 'Elan SE', 'Elan S2 M100'], 'lotus-elite-1957': ['Elite', 'Elite Type 14'],
    'detomaso-longchamp': ['Longchamp GTS', 'Longchamp Spyder'], 'iso-rivolta': ['Rivolta', 'IR 300', 'IR300', 'IR 340', 'Rivolta GT'], 'alpina-b7': ['B7 Biturbo', 'BMW|Alpina B7'], 'alpina-b5': ['B5 Touring', 'BMW|Alpina B5'],
    /* … puis les classiques et la rue. */
    'ac-ace': ['Ace Bristol', 'Aceca', 'Ace Roadster'], 'reliant-scimitar': ['Scimitar', 'Scimitar GTC'], 'reliant-robin': ['Robin 850'], 'rover-p5': ['P5', 'P5B', 'P5B Coupé', '3 Litre', '3.5 Litre'], 'rover-400-45': ['400', '45', '414', '416', '418', '420', '45 1.8', '400 Tourer'],
    'triumph-dolomite': ['Dolomite Sprint', 'Dolomite 1850'], 'triumph-vitesse': ['Vitesse Cabriolet', 'Vitesse 2 Litre'], 'mg-mgc': ['MGC GT', 'MGC Roadster'], 'mg-zt': ['ZT-T', 'ZTT', 'ZT 190', 'ZT 260'], 'austin-allegro': ['Allegro 1300'],
    'jaguar-mark-1': ['Mk1', 'Mk 1', 'Mark I', 'Mk I', '3.4 Litre', '2.4 Litre'], 'jaguar-mark-x': ['Mark X', 'Mk X', 'Mk10', 'Mark 10', '420 G', '420G'], 'jaguar-c-type': ['Type C', 'XK120C', 'XK120-C'], 'tvr-s': ['S1', 'S2', 'S3', 'S4', 'S3C', 'V8S'],
    'bmw-700': ['700 LS', '700 Coupé'], 'bmw-501-502': ['501', '502', '502 V8'], 'mercedes-170-v': ['170V', '170', 'W136'], 'mercedes-300-adenauer': ['300 Adenauer', 'Adenauer', 'W186', 'W189'], 'vw-iltis': ['Type 183', 'Bombardier|Iltis', 'Audi|Iltis'], 'vw-santana': ['Santana GX5', 'Santana GL'],
    'dkw-junior': ['Junior', 'F11', 'F12', 'Junior de Luxe', 'Auto Union|DKW Junior'], 'dkw-3-6': ['3-6', '3 6', 'F91', 'F93', 'F94', 'Sonderklasse'], 'wartburg-311': ['311 Coupé', '311 Camping', '312', '313'], 'goggomobil-ts': ['T', 'TS', 'T 250', 'T 300', 'T 400', 'TS 250', 'TS 300', 'TS 400', 'Goggomobil', 'Glas|Goggomobil', 'Glas|Goggomobil TS', 'Glas|Goggomobil T'],
    'opel-diplomat': ['Diplomat', 'Admiral', 'Kapitän', 'Diplomat V8'], 'opel-frontera-2024': ['Frontera', 'Frontera Electric', 'Frontera Hybrid', 'Nouveau Frontera'], 'ford-granada': ['Granada', 'Consul', 'Granada Ghia', 'Consul GT'], 'ford-taunus': ['Taunus TC', 'Taunus GXL', 'Taunus 1600', 'Taunus Ghia'], 'ford-scorpio': ['Scorpio Cosworth', 'Scorpio Ghia', 'Granada Scorpio'], 'ford-orion': ['Orion Ghia', 'Orion GL'],
    'volvo-164': ['164 E', '164E'], 'volvo-262-c': ['262C', '262', '262 Bertone', '262 C Bertone'], 'volvo-780': ['780 Bertone', '780 Coupé'], 'volvo-240': ['242', '244', '245', '240 GL', '240 Break', '240 Polar', '260', '264', '265'],
    'fiat-campagnola': ['Nuova Campagnola', 'Campagnola 1107'], 'fiat-1500-cabriolet': ['1200', '1500 Cabriolet', '1500 Spider', '1200 Cabriolet', '1200 Spider', '1600 S Cabriolet', '1600 S', '1500 S'], 'lancia-appia': ['Appia Zagato', 'Appia Coupé', 'Appia Berlina'], 'lancia-aurelia': ['Aurelia', 'Aurelia GT', 'Aurelia B20 GT'], 'fiat-punto': ['Grande Punto', 'Punto Evo'], 'abarth-600e': ['600e Scorpionissima', '600e Turismo', 'Fiat|600e Abarth', 'Fiat|Abarth 600e'],
    'innocenti-mini': ['Mini 90', '120', 'Mini 120', 'Mini', 'Mini De Tomaso', 'Mini Bertone', 'Turbo De Tomaso', 'Minitre', '990', 'De Tomaso'], 'simca-1200-s': ['1000 Coupé', '1200 S', '1200 S Coupé', '1200S', 'Coupé 1000', 'Coupé 1200 S'], 'talbot-tagora': ['Tagora GLS', 'Tagora SX', 'Simca|Tagora'], 'hommell-berlinette': ['Berlinette Échappement', 'Berlinette RS', 'Berlinette RS2'], 'citroen-axel': ['Axel 11', 'Axel 12', 'Oltcit|Club', 'Oltcit|Axel'],
    'vespa-400': ['Vespa 400', 'ACMA|400', 'ACMA|Vespa 400', 'Piaggio|Vespa 400'], 'panhard-cd': ['CD GT', 'CD Rallye'], 'toyota-verso-s': ['Verso S', 'Ractis', 'Space Verso'], 'subaru-tribeca': ['B9 Tribeca', 'B9'], 'chevrolet-malibu': ['Malibu LTZ', 'Malibu Maxx'], 'dodge-magnum': ['Magnum R/T', 'Magnum SRT8', 'Magnum RT'],
    'dodge-durango': ['Durango R/T', 'Durango GT', 'Durango Citadel', 'Durango SXT'], 'pontiac-solstice': ['Solstice GXP', 'Solstice Coupé'], 'plymouth-duster': ['Duster 340', 'Valiant Duster'], 'ford-pinto': ['Pinto Runabout', 'Pinto Wagon'], 'ford-galaxie-500': ['Galaxie'],
    'cadillac-cts': ['CTS Coupé', 'CTS Sport Wagon', 'CTS 3.6'], 'cadillac-bls': ['BLS Wagon'], 'dodge-avenger': ['Avenger SXT'], 'chrysler-sebring': ['Sebring Cabrio', 'Sebring Convertible'], 'infiniti-ex': ['EX', 'QX50', 'EX30d', 'EX35', 'EX37'], 'infiniti-q70': ['M', 'Q70', 'M30d', 'M35h', 'M35', 'M37', 'M45'],
    /* Point 38, suite (v20.242.0) : circuit, rallye et dernières voitures de rue. */
    'citroen-evasion': ['Synergie'], 'ssangyong-korando': ['Daewoo|Korando'], 'fiat-126': ['126p', 'Polski Fiat|126p', 'FSM|126p'], 'lexus-ls400': ['Toyota|Celsior'], 'suzuki-vitara': ['Santana|Vitara'], 'peugeot-504': ['504 4x4', 'Dangel|504'], 'hyundai-galloper': ['Galloper|Galloper', 'Galloper II'],
    'peugeot-908': ['908', '908 HDi'], 'audi-q4-e-tron': ['Q4 Sportback e-tron'], 'audi-q6-e-tron': ['Q6 Sportback e-tron'], 'oreca-07': ['07 LMP2', '07 Gibson'], 'ligier-js-p320': ['JSP320', 'JS P320 LMP3', 'P320'], 'audi-r8-lms': ['R8 LMS', 'R8 GT3', 'R8 LMS GT3 evo II', 'R8 LMS evo'], 'bentley-continental-gt3': ['Continental GT GT3'], 'ferrari-488-gt3': ['488 GT3 Evo'],
    'ginetta-g55': ['G55', 'G55 Cup'], 'renault-rs01': ['RS01', 'RS 01', 'R.S.01', 'R.S. 01 GT3'], 'norma-m20': ['M20', 'M20FC', 'M20 FC CN'], 'legends-car': ['Legends Car', 'Legend Car', 'Legends Cars Cup', '34 Ford', '37 Ford'],
    'peugeot-208-rally4': ['208 R4', '208 Rally 4', '208 Rally6'], 'skoda-fabia-rally2': ['Fabia RS Rally2', 'Fabia R5', 'Fabia Rally2 evo', 'Fabia RS Rally 2', 'Fabia Rally 2'], 'citroen-c3-wrc': ['C3 WRC Plus'], 'ford-fiesta-wrc': ['Fiesta RS WRC', 'Fiesta WRC Plus'],
    'hyundai-i20-wrc': ['i20 WRC', 'i20 Coupe WRC'], 'ford-focus-wrc': ['Focus RS WRC'], 'vw-polo-wrc': ['Polo WRC'], 'peugeot-306-maxi': ['306 Maxi Kit Car', '306 Kit Car'], 'sauber-c9': ['Mercedes C9', 'Mercedes-Benz|C9', 'Mercedes-Benz|Sauber C9'],
    'bmw-m-hybrid-v8': ['M Hybrid', 'M LMDh', 'M Hybrid V8 LMDh'], 'lola-t70': ['T70 Mk3', 'T70 Mk3B', 'T70 Mk2'], 'porsche-906': ['Carrera 6', '906 Carrera 6'], 'porsche-908': ['908/02', '908/03', '908/3'], 'porsche-934': ['934 Turbo', '934 RSR'],
    'audi-coupe-b3': ['Coupé', 'Coupé quattro', 'Coupé 2.3', '80 Coupé'], 'audi-90': ['90 quattro', '90 20V'], 'audi-s2': ['S2 Avant', 'S2 Coupé', 'S2 quattro'], 'audi-200': ['200 Turbo', '200 quattro', '200 20V', '5000'],
    'audi-allroad': ['Allroad', 'allroad quattro', 'A6 allroad quattro', 'A6 Allroad C5'], 'audi-a6-e-tron': ['A6 Sportback e-tron', 'A6 Avant e-tron', 'A6 e-tron Avant'], 'audi-q8-e-tron': ['e-tron', 'e-tron quattro', 'e-tron 50', 'e-tron 55', 'e-tron Sportback', 'e-tron S', 'Q8 Sportback e-tron', 'SQ8 e-tron'],
    'mercedes-classe-s': ['W140', 'W220', 'W221', 'W222', 'W223', 'Maybach S 500', 'Maybach S 560', 'Maybach S 580', 'Maybach S 600', 'Maybach S 650', 'Maybach S 680', 'Classe S Maybach', 'Maybach|S 500', 'Maybach|S 560', 'Maybach|S 580', 'Maybach|S 600', 'Maybach|S 650', 'Maybach|S 680', 'Maybach|Classe S', '400 SE', '400 SEL', '600 SE', '600 SEL'], 'opel-gt-classic': ['GT', 'GT 1900', 'GT/J'], 'alfa-spider-916': ['Spider'],
    'mercedes-560-sec': ['560 SEC', '500 SEC', '420 SEC', '380 SEC', 'C126', 'SEC'], 'mercedes-450-sel-69': ['6.9', '450SEL 6.9', '450 SEL 6,9'], 'mercedes-clc': ['Classe CLC'], 'mercedes-eqv': ['EQV 250', 'EQV 300'],
    'alfa-spider-939': ['Spider', 'Spider 939', 'Spider 2.2 JTS', 'Spider 3.2 V6', 'Spider JTDm'], 'alfa-90': ['90 2.5', '90 Super'], 'mini-coupe': ['Cooper S Coupé', 'Cooper Coupé', 'John Cooper Works Coupé', 'R58'], 'mini-roadster': ['Cooper S Roadster', 'Cooper Roadster', 'John Cooper Works Roadster', 'R59'],
    'vw-beetle-2011': ['Beetle', 'The Beetle', 'Beetle Dune', 'Beetle R-Line', 'Coccinelle 2012'], 'vw-411': ['411', '412', '411 LE', '412 LS', 'Type 4'], 'vw-k70': ['K 70', 'K70 L'], 'opel-gt-2007': ['GT', 'GT Roadster', 'GT 2007'],
    'ford-puma-1997': ['Puma Coupé', 'Racing Puma', 'Puma 1.7'], 'ford-maverick': ['Maverick', 'Maverick 4x4'], 'fiat-palio': ['Palio Weekend'], 'lancia-flavia': ['Flavia Coupé', 'Flavia Convertible'], 'cupra-ateca': ['SEAT|Cupra Ateca', 'SEAT|Ateca Cupra'],
    'volvo-c40': ['C40', 'EC40', 'C40 Recharge'], 'volvo-s70': ['S70 T5', 'S70 R'], 'renault-thalia': ['Thalia', 'Symbol', 'Clio Symbol', 'Clio Classic', 'Clio Thalia'], 'aixam-crossline': ['Crossover', 'Crossline GT', 'Crossover GT'],
    'mia-electric': ['Mia L', 'Mia Electric'], 'iveco-massif': ['Campagnola'], 'bertone-freeclimber': ['Freeclimber 2', 'Freeclimber II'], 'subaru-impreza': ['Impreza 2.0', 'Impreza GX', 'Impreza 1.6', 'Impreza 2.0R', 'Impreza 1.5R'], 'suzuki-liana': ['Aerio'], 'suzuki-x-90': ['X90'], 'suzuki-e-vitara': ['eVitara'],
    'honda-legend': ['Legend Coupé', 'Acura|Legend', 'Acura|RL', 'Acura|RLX'], 'honda-eny1': ['eNy1', 'eN y1'], 'honda-prelude-2025': ['Prelude e:HEV', 'Prelude 2026'], 'toyota-yaris-verso': ['FunCargo', 'Fun Cargo'], 'toyota-picnic': ['Ipsum'], 'toyota-highlander': ['Kluger', 'Highlander Hybrid'], 'toyota-4runner': ['4 Runner', 'Hilux Surf'],
    'nissan-maxima': ['Maxima QX', 'QX'], 'nissan-tiida': ['Versa'], 'mazda-bt-50': ['BT50'], 'mazda-6e': ['Mazda6e', 'EZ-6'], 'lexus-sc-430': ['SC', 'SC430'], 'lexus-ls': ['LS 460', 'LS 430', 'LS 500', 'LS 500h', 'LS 600h'], 'lexus-lm': ['LM 350h', 'LM 300h', 'LM 500h'], 'infiniti-g37': ['G37S', 'G37 Coupé', 'G37 Cabriolet'], 'infiniti-q60': ['Q60S', 'Q60 S'],
    'mitsubishi-starion': ['Dodge|Conquest', 'Chrysler|Conquest'], 'mitsubishi-space-runner': ['RVR'], 'daihatsu-charade': ['Charade GTti', 'Charade Turbo'], 'daihatsu-feroza': ['Sportrak'], 'isuzu-trooper': ['Bighorn', 'Holden|Jackaroo', 'Acura|SLX'],
    'hyundai-elantra': ['Lantra', 'Avante'], 'hyundai-h-1': ['H1', 'Starex', 'Grand Starex', 'iLoad', 'iMax', 'Satellite', 'H-1 Travel', 'H-1 Satellite'], 'hyundai-ix55': ['Veracruz'], 'kia-pv5': ['PV5 Cargo', 'PV5 Passenger'], 'kia-opirus': ['Amanti'], 'kia-shuma': ['Spectra'], 'kia-k4': ['K4 Sportswagon'],
    'genesis-g80': ['Electrified G80'], 'genesis-gv80': ['GV80 Coupé'], 'daewoo-espero': ['Aranos'], 'daewoo-nexia': ['Cielo', 'Racer'], 'daewoo-tacuma': ['Tacuma', 'Rezzo', 'Chevrolet|Tacuma', 'Chevrolet|Rezzo'], 'daewoo-evanda': ['Magnus', 'Chevrolet|Evanda'],
    'ssangyong-musso': ['Musso Sports', 'Musso Grand', 'Daewoo|Musso'], 'ssangyong-rodius': ['Stavic', 'Turismo'], 'ssangyong-actyon': ['Actyon Sports'], 'ssangyong-torres': ['Torres EVX'], 'byd-atto-2': ['Yuan Up'], 'omoda-9': ['C9'], 'jaecoo-5': ['J5'], 'nio-el6': ['ES6'], 'hongqi-e-hs9': ['EHS9'],
    'ora-03': ['03', 'Funky Cat', 'Good Cat', 'GWM|Ora 03', 'GWM|Ora Funky Cat', 'Great Wall|Ora 03'], 'seres-3': ['DFSK|Seres 3', 'DFSK|Seres'], 'chrysler-neon': ['Dodge|Neon', 'Plymouth|Neon'], 'chrysler-stratus': ['Stratus Cabrio', 'Dodge|Stratus'],
    'zastava-yugo': ['Yugo 45', 'Yugo 55', 'Yugo 65', 'Yugo GV', 'Koral', 'Yugo Koral', 'Yugo|Yugo', '45', '55', '65'], 'fso-polonez': ['Polonez Caro', 'Polonez Atu'], 'uaz-469': ['469', 'Hunter'], 'gaz-volga': ['M21', 'M-21', '21', '24', 'GAZ-21', 'GAZ-24', '21 Volga', '24 Volga', 'Volga 21', 'Volga 24'],
    /* Point 38, suite (v20.241.0) : la rue d'aujourd'hui et les youngtimers. Un nom porté par deux voitures (« Tipo », « 600 ») est déclaré aux
       deux : la réponse hésite et montre les deux, le joueur choisit. */
    'fiat-tipo-2015': ['Tipo', 'Tipo Cross', 'Tipo SW', 'Tipo Station Wagon'], 'fiat-600e': ['600', '600 Hybrid', '600 Hybride'], 'fiat-topolino-2023': ['Topolino', 'Topolino Dolcevita'], 'renault-express-2021': ['Express', 'Express Van'],
    'mercedes-classe-r': ['R 280', 'R 300', 'R 320', 'R 350', 'R 500'], 'mercedes-gl': ['GL 320', 'GL 350', 'GL 420', 'GL 450', 'GL 500'], 'mercedes-classe-x': ['X 220 d', 'X 250 d', 'X 350 d'], 'mercedes-classe-t': ['T 160', 'T 160 d', 'T 180', 'T 180 d', 'EQT'],
    'mercedes-cl': ['CL 500', 'CL 600', 'CL 420', 'CL 55 AMG', 'CL 63 AMG', 'CL 65 AMG'], 'mercedes-cle': ['CLE 200', 'CLE 220 d', 'CLE 300', 'CLE 450', 'CLE Coupé', 'CLE Cabriolet'], 'mercedes-glk': ['GLK 200', 'GLK 220', 'GLK 250', 'GLK 320', 'GLK 350'],
    'smart-1': ['Hashtag One', 'Hashtag 1'], 'smart-3': ['Hashtag Three', 'Hashtag 3'], 'smart-5': ['Hashtag Five', 'Hashtag 5'], 'mg5-ev': ['5', 'MG 5 SW', 'MG5 SW', '5 EV'], 'mg-s5': ['S5', 'MGS5', 'MGS5 EV'], 'omoda-5': ['C5', 'E5'], 'jaecoo-7': ['J7'],
    'kia-optima': ['Magentis', 'K5', 'Optima Sportswagon'], 'kia-carnival': ['Sedona', 'Grand Carnival'], 'kia-cerato': ['Forte'], 'hyundai-coupe': ['Tiburon', 'Tuscani'], 'hyundai-atos': ['Atoz', 'Atos Prime', 'Santro', 'Amica'],
    'toyota-previa': ['Estima'], 'toyota-carina': ['Carina E', 'Carina II'], 'toyota-starlet': ['Glanza', 'Starlet Glanza', 'Starlet GT Turbo'], 'nissan-terrano': ['Terrano II', 'Terrano 2'],
    'honda-crx-del-sol': ['Del Sol', 'CRX del Sol', 'Civic del Sol'], 'honda-fr-v': ['Edix'], 'mazda-323': ['323F', '323 F', 'Familia'], 'mazda-626': ['Capella'], 'mazda-5': ['5'], 'mazda-xedos-6': ['Xedos'], 'subaru-xv': ['Crosstrek', 'XV Crosstrek', 'Impreza XV'], 'subaru-outback': ['Legacy Outback'],
    'suzuki-samurai': ['Samurai', 'SJ', 'SJ410', 'SJ413', 'Santana|Samurai'], 'suzuki-wagon-r': ['Wagon R'], 'lexus-ct': ['CT 200h'], 'lexus-gs': ['GS 300', 'GS 300h', 'GS 450h', 'GS 430', 'GS 460', 'GS 250', 'Toyota|Aristo'], 'lexus-es': ['ES 300h', 'ES 250', 'ES 350', 'Toyota|Windom'], 'lexus-rz': ['RZ 450e', 'RZ 300e'],
    'mitsubishi-lancer': ['Lancer Sportback'], 'mitsubishi-space-wagon': ['Chariot'], 'mitsubishi-i-miev': ['iMiEV', 'i MiEV'], 'infiniti-qx70': ['FX', 'QX70', 'FX30d', 'FX35', 'FX37', 'FX45', 'FX50'], 'daihatsu-cuore': ['Mira'],
    'daewoo-lacetti': ['Chevrolet|Lacetti', 'Chevrolet|Nubira'], 'ssangyong-tivoli': ['XLV', 'Tivoli XLV'], 'opel-rocks-e': ['Rocks Electric', 'Rocks'], 'ds-n8': ['N8', 'No 8', 'DS 8', 'Numéro 8'], 'ineos-grenadier': ['Quartermaster', 'Grenadier Quartermaster'],
    'volvo-440': ['440', '460'], 'fiat-131': ['131 Mirafiori', 'Mirafiori', '131 Racing'], 'fiat-132': ['132', 'Argenta'], 'fiat-130': ['130 Coupé'], 'fiat-125': ['125 Special', '125 S', 'Polski Fiat|125p', 'FSO|125p', '125p'], 'alfa-145': ['145', '146'],
    'rover-800': ['820', '825', '827', '827 Sterling', 'Sterling', '820 Vitesse', '827 Vitesse'], 'ford-probe': ['Probe GT'], 'fiat-600': ['600 D', '600 Multipla'], 'fiat-topolino-500a': ['Topolino', '500 Topolino'], 'suzuki-s-cross': ['SX4 S-Cross'],
    'renault-4': ['4', '4L', 'R4L'], 'renault-5': ['Super 5', '5 Alpine', '5 Alpine Turbo', 'R5 Alpine', 'R5 Alpine Turbo'], 'renault-clio-rs-line': ['Clio 5 RS Line', 'Clio V RS Line'],
    'renault-20-30': ['20', '30'], 'renault-4-etech': ['4 E-Tech'], 'renault-super5-gt': ['Super 5 GT Turbo', '5 GT Turbo'],
    'peugeot-traveller': ['Expert', 'Traveller', 'Expert Tepee', 'e-Expert', 'e-Traveller'], 'peugeot-partner': ['Partner Tepee', 'e-Partner'], 'peugeot-206': ['206+'],
    'citroen-2cv': ['2CV6', '2CV4', '2CV Charleston', 'Azu', 'AK 400', 'AZL'], 'citroen-ds-classic': ['DS', 'DS 19', 'DS 20', 'DS 21', 'DS 23', 'DS Pallas', 'ID', 'ID 19', 'ID 20', 'ID 21'], 'citroen-gs': ['GS', 'GSA'], 'citroen-zx-16v': ['ZX 16V', 'ZX Volcane'],
    'citroen-c4-picasso': ['C4 Picasso', 'Grand C4 Picasso', 'C4 SpaceTourer', 'Grand C4 SpaceTourer'], 'citroen-jumpy': ['Dispatch', 'SpaceTourer', 'ë-Jumpy', 'ë-SpaceTourer'], 'citroen-jumper': ['Relay'],
    'ds-3': ['Citroën|DS3', 'DS 3 Crossback'], 'ds-4-moderne': ['Citroën|DS4', 'N°4'], 'ds-5': ['Citroën|DS5'], 'ds-7': ['DS 7 Crossback'],
    'vw-transporter': ['Transporter T5', 'Transporter T6', 'T5', 'T6', 'T6.1', 'T7', 'Multivan', 'Caravelle', 'California'], 'vw-t4': ['T4', 'Combi T4'], 'vw-t3': ['T3', 'Combi T3'],
    'vw-combi': ['Combi', 'T1', 'T2', 'Combi T1', 'Combi T2', 'Type 2', 'Kombi', 'T2a', 'T2b', 'Split', 'Split Screen', 'Bay Window', 'Westfalia', 'Samba'], 'vw-coccinelle': ['Beetle', 'Käfer', 'Type 1', 'Cox', '1200', '1300', '1302', '1303', '1302 S', '1303 S', '1303 Cabriolet', 'Super Beetle'], 'vw-new-beetle': ['Beetle'], 'vw-up': ['e-up!'], 'vw-id4': ['ID.4', 'ID.5'], 'vw-cc': ['Passat CC', 'CC'], 'vw-crafter': ['Grand California'],
    'vw-golf-g60': ['Golf G60', 'Golf Rallye'], 'vw-golf-mk1': ['Golf 1', 'Golf I'], 'vw-golf-gti-mk1': ['Golf 1 GTI', 'Golf I GTI', 'Golf GTI 1'],
    'audi-quattro': ['Ur-Quattro'], 'audi-rs3': ['RS3 Sportback', 'RS3 Berline'], 'audi-rs6': ['RS6'], 'audi-rs4': ['RS4'], 'audi-rs2': ['RS2'], 'audi-rs7': ['RS7'], 'audi-s7': ['S7'], 'audi-s1': ['S1'], 'audi-rsq3': ['RSQ3'], 'audi-rsq8': ['RSQ8'],
    'bmw-330i': ['330i', '330e'], 'bmw-335i': ['335i'], 'bmw-m550i': ['M550i', '540i'], 'bmw-x3m': ['X3 M', 'X4 M'], 'bmw-x5m-comp': ['X6 M'], 'bmw-m135i': ['M135i', 'M140i'], 'bmw-m235i': ['M235i', 'M240i'],
    'mercedes-ml': ['ML'], 'mercedes-classe-v': ['Marco Polo'], 'mercedes-190': ['190', '190E', '190D', 'W201'], 'mercedes-w124': ['W124', 'Classe E (W124)', '200 E', '220 E', '260 E', '300 E', '320 E', '400 E', '300 CE', '320 CE', '220 CE', '300 TE', '320 TE', '220 TE', '300 CE-24', '300 TE 4Matic', 'C124', 'S124', '200 TE', '250 D', '250 TD', '300 D Turbo', '200 (W124)', '200 D (W124)', '200 T (W124)', '230 E (W124)', '230 CE (W124)', '230 TE (W124)', '280 E (W124)', '280 TE (W124)', '300 D (W124)', '300 TD (W124)', 'Classe E C124', 'Classe E S124'], 'mercedes-a45': ['A45', 'A45 AMG'], 'mercedes-c63': ['C63 S', 'C63 AMG'],
    'mercedes-e63': ['E63 S', 'E63 AMG'], 'mercedes-g63': ['G63 AMG'], 'mercedes-glc43': ['GLC 43', 'GLC 63', 'GLC 63 S'], 'mercedes-gle63': ['GLE 53', 'GLE 63', 'GLE 63 S'], 'mercedes-amg-gt': ['AMG GT', 'AMG GT S', 'GT 63', 'GT 63 S', 'AMG GT 63', 'AMG GT 63 S'], 'mercedes-gt63': ['GT 63', 'GT 63 S', 'AMG GT 63', 'AMG GT 63 S', 'AMG GT 4 portes', 'GT 63 S 4 portes'],
    'opel-combo': ['Combo Life', 'Combo Cargo'], 'opel-vivaro': ['Zafira Life'], 'renault-scenic': ['Mégane Scénic'], 'ford-c-max': ['Focus C-Max'], 'volvo-xc40': ['EX40'],
    'ford-transit-custom': ['Transit Custom', 'Tourneo Custom'], 'ford-transit-connect': ['Transit Connect', 'Tourneo Connect', 'Grand Tourneo Connect'], 'ford-mustang-boss': ['Mustang Boss 302', 'Mustang Boss 429'], 'ford-mustang-shelby': ['GT350', 'GT350R', 'GT500', 'GT500KR', 'Mustang GT350R', 'Ford|Mustang GT350', 'Ford|Mustang GT350R', 'Ford|Mustang GT500', 'Ford|Shelby GT350', 'Ford|Shelby GT500', 'Mustang GT350', 'Mustang GT500', 'Ford|Mustang Shelby GT350', 'Ford|Mustang Shelby GT500'],
    'ford-fiesta-xr2i': ['Fiesta XR2i', 'Fiesta RS Turbo'],
    'fiat-fiorino': ['Fiorino', 'Qubo', 'Fiorino Qubo'], 'fiat-scudo': ['E-Scudo'], 'fiat-ulysse': ['E-Ulysse'], 'opel-movano': ['Movano-e'],
    'nissan-primastar': ['NV300'], 'nissan-nv200': ['e-NV200', 'Evalia', 'NV200 Evalia'], 'mitsubishi-l200': ['Triton', 'Strada'], 'volvo-xc70': ['V70 XC', 'V70 Cross Country'], 'citroen-saxo-vts': ['Saxo VTR'], 'suzuki-alto-works': ['Alto Works'],
    'fiat-500': ['500C', '500e', '500 Hybrid'], 'fiat-500-classic': ['Nuova 500', '500 (1957)', '500 Classic', '500 Giardiniera', '500 Nuova', '500 F', '500 D', '500 R', 'Autobianchi|Giardiniera'], 'fiat-punto-gt': ['Punto GT', 'Punto HGT', 'Punto Abarth', 'Abarth|Grande Punto', 'Abarth|Punto Evo', 'Abarth|Punto'],
    'abarth-595': ['595 Competizione', '695', '500', 'Fiat|500 Abarth', 'Fiat|Abarth 500', 'Fiat|Abarth 595'],
    'toyota-gr86': ['GT86'], 'toyota-supra-mk4': ['Supra MK4', 'Supra Mk IV', 'Supra RZ'], 'toyota-supra-mk3': ['Supra MK3', 'Supra Mk III'], 'mitsubishi-evo': ['Lancer Evo', 'Evo'], 'toyota-proace': ['Proace Verso'], 'toyota-proace-city': ['Proace City Verso'], 'toyota-aygo': ['Aygo X-Play', 'Aygo X-Cite', 'Aygo X-Clusiv'],
    'kia-ceed': ['ProCeed', "Pro Cee'd"],
    'seat-leon-cupra': ['SEAT|León Cupra', 'SEAT|León Cupra R'], 'seat-ibiza-cupra': ['Ibiza Cupra', 'SEAT|Ibiza Cupra', 'SEAT|Ibiza Bocanegra'],
    'mazda-2': ['2'], 'mazda-3': ['3'], 'mazda-6': ['6'], 'mg-3': ['3'], 'mg-4': ['4', 'MG4 Electric'], 'mg-hs': ['EHS'],
    'mini-cooper': ['Hatch', 'One', 'Cabrio', 'Cooper D', 'Cooper SE', '5 portes'], 'mini-countryman': ['Cooper Countryman', 'Cooper S Countryman', 'Cooper SE Countryman'], 'mini-clubman': ['Cooper Clubman', 'Cooper S Clubman', 'Clubman S', 'Clubman JCW', 'JCW Clubman', 'John Cooper Works Clubman'], 'mini-paceman': ['Cooper Paceman', 'Cooper S Paceman', 'John Cooper Works Paceman', 'JCW Paceman'], 'mini-jcw': ['JCW'], 'mini-jcw-gp': ['John Cooper Works GP', 'GP', 'GP2', 'GP3', 'John Cooper Works GP3', 'JCW GP3'], 'mini-countryman-jcw': ['Countryman JCW'], 'mini-classic': ['Mini', 'Austin|Mini', 'Rover|Mini', 'Austin Mini', 'Mini 1000', 'Morris|Mini', 'Morris|Mini Cooper', 'Morris|Mini Minor', 'Wolseley|Hornet', 'Riley|Elf'],
    'landrover-evoque': ['Range Rover Evoque'], 'landrover-rr-sport': ['Sport'], 'landrover-velar': ['Velar'], 'landrover-defender': ['Defender 90', 'Defender 110', 'Defender 130'], 'landrover-defender-classic': ['Defender 90', 'Defender 110', 'Series I', 'Series II', 'Series III', 'Series 1', 'Series 2', 'Series 3', 'Series IIA'],
    'porsche-911': ['911', '911 E', '911 L', '911 Carrera 4', 'Carrera', 'Carrera 4', '992', '991', '997', '996'], 'porsche-911-carrera-s': ['911 Carrera 4S', 'Carrera S', 'Carrera 4S'], 'porsche-911-gts': ['911 Carrera 4 GTS', '911 GTS', 'Carrera GTS', 'Carrera 4 GTS'], 'porsche-911-turbo': ['911 Turbo S', '930', '930 Turbo'],
    'porsche-956-962': ['956', '962'], 'porsche-macan-gts': ['Macan GTS', 'Macan Turbo'], 'porsche-taycan-turbo': ['Taycan Turbo', 'Taycan Turbo S'], 'porsche-cayenne-turbo': ['Cayenne Turbo', 'Cayenne Turbo S', 'Cayenne Turbo GT'],
    'porsche-cayman-gt4': ['718 Cayman GT4', 'Cayman GT4', '718 Cayman GT4 RS', 'GT4', 'GT4 RS'], 'porsche-boxster': ['718 Boxster', '986', '987', '981'], 'porsche-boxster-s': ['718 Boxster S'], 'porsche-boxster-spyder': ['718 Spyder'], 'porsche-cayman': ['718 Cayman', '987', '981'], 'porsche-cayman-s': ['718 Cayman S'],
    'alpine-a110-og': ['A110 1600S', 'A110 1300'], 'alpine-gta': ['GTA', 'A610', 'V6 GT', 'V6 Turbo', 'GTA V6 Turbo', 'Renault|Alpine GTA', 'Renault|GTA', 'Renault|Alpine V6 Turbo'], 'alpine-a110': ['A110 GT'], 'alpine-a110-s': ['A110 S'],
    'jaguar-xk': ['XK', 'XKR'], 'jaguar-ftype-r': ['F-Type R', 'F-Type SVR'],
    'ferrari-ff': ['FF', 'GTC4Lusso'], 'ferrari-400': ['400', '412', '400i', '412i', '400 Automatic'], 'ferrari-monza-sp': ['Monza SP1', 'Monza SP2'], 'mclaren-720s': ['720S', '750S'], 'ultima-gtr': ['GTR'], 'amc-javelin': ['Javelin', 'AMX'], 'cord-810': ['810', '812'],
    'chevrolet-aveo': ['Kalos', 'Daewoo|Kalos'], 'daewoo-matiz': ['Chevrolet|Matiz'], 'smart-roadster': ['Roadster Coupé', 'Roadster Brabus'], 'honda-civic-si': ['Civic Si'], 'lancia-delta': ['Delta HF Integrale', 'Delta Integrale Evoluzione', 'Delta HF Turbo', 'Delta HF 4WD', 'Delta Evoluzione', 'Delta HF'],
    // rebaptisée, ou vendue sous un autre nom : ce que disent nos propres fiches
    'mercedes-slk': ['SLC'], 'opel-speedster': ['VX220'], 'vw-181': ['Thing', 'Trekker', 'Type 181'], 'autozam-az1': ['Suzuki|Cara'], 'plymouth-prowler': ['Chrysler|Prowler'],
    // le surnom suffit (celui de la Topolino, non : Fiat en vend une nouvelle depuis 2023)
    'ford-falcon': ['Falcon Sprint', 'Falcon Futura'], 'ford-falcon-xb': ['Falcon XB', 'Falcon XB GT'], 'cadillac-de-ville': ['DeVille', 'Coupe de Ville', 'Sedan de Ville', 'Coupe DeVille', 'Sedan DeVille'], 'austin-healey-100': ['100-4', '100M', '100S', 'BN1', 'BN2', '100-6'], 'aston-rapide': ['Rapide S', 'Rapide AMR'],
    'ferrari-daytona-365': ['Daytona', 'Daytona Spider', '365 GTS/4', '365 GTB4'], 'ferrari-testarossa': ['512 TR', 'F512 M', '512 M'], 'ruf-ctr': ['Yellowbird'], 'nissan-hakosuka': ['Hakosuka'], 'uaz-452': ['Bukhanka', 'Buchanka', 'Boukhanka', '452'], 'porsche-935': ['Moby Dick'], 'lada-2101': ['Jigouli', '1200', '1300', '1500', '1600', '2102', '2103', '2104', '2105', '2106', '2107', 'Nova', 'Riva'],
    // nom long de la fiche, nom court de la rue
    /* Une 911 dite sans « 911 ». TOUTES les versions, pas seulement les plus connues : « GT3 » seul étant déclaré, « GT3 R » (la voiture de
       course) et « GT3 Touring » devenaient d'office la GT3 de route. « Turbo S » reste une piste : c'est aussi une Taycan ou un Cayenne. */
    'porsche-911-gt3': ['GT3'], 'porsche-911-gt3rs': ['GT3 RS'], 'porsche-911-gt2rs': ['GT2 RS'], 'porsche-911-gt3-r': ['GT3 R'], 'porsche-911-cup': ['GT3 Cup'], 'porsche-911-gt3-touring': ['GT3 Touring'],
    'porsche-911-gt2rs-clubsport': ['GT2 RS Clubsport'], 'porsche-911-gt2': ['GT2'], 'porsche-911-gt1': ['GT1'], 'porsche-911-rsr': ['RSR'], 'porsche-911-targa': ['Targa', '911 Targa 4 GTS', 'Targa 4 GTS', '911 E Targa', '911 S Targa', '911 T Targa'], 'porsche-911-dakar': ['Dakar'], 'porsche-911-st': ['S/T'], 'porsche-911-sport-classic': ['Sport Classic'],
    'porsche-911-carrera-rs-27': ['Carrera RS 2.7', '911 RS 2.7', '911 2.7 RS'], 'porsche-cayman-gts': ['718 Cayman GTS', 'Cayman GTS', 'Cayman GTS 4.0'],
    'ferrari-308': ['308', '308 GTB', '308 GTS'], 'ferrari-dino': ['Dino', 'Dino 246', 'Dino 246 GTS', 'Dino|246 GT', 'Dino|246 GTS'], 'ferrari-360-challenge-stradale': ['Challenge Stradale'], 'ferrari-458-speciale-a': ['458 Speciale Aperta'], 'bentley-blower': ['Blower', '4½ Litre'],
    'mercedes-300sl': ['300 SL Papillon', '300 SL Roadster', 'W198'], 'mercedes-pagode': ['Pagode', '230 SL', '250 SL', 'W113', '280 SL (W113)'], 'mercedes-190e-cosworth': ['190E Cosworth'], 'peugeot-205-t16': ['205 T16', '205 Turbo 16'], 'subaru-22b': ['22B', 'Impreza 22B'], 'simca-1000': ['1000 Rallye', 'Rallye 1', 'Rallye 2', '1000 Rallye 1'],
    'pontiac-firebird': ['Trans Am', 'Firebird', 'Firebird Formula'], 'jeep-trackhawk': ['Trackhawk'], 'lambo-countach-qv': ['Countach QV'], 'vw-golf-16s': ['Golf 2 GTI 16S', 'Golf II GTI 16S', 'Golf GTI 16V', 'Golf GTI 16S'], 'toyota-gr-supra': ['Supra A90', 'Supra MK5', 'Supra Mk V'],
    'ford-escort-cosworth': ['Escort Cosworth'], 'ford-sierra-cosworth': ['Sierra Cosworth'],
    // la version électrique porte le nom de la voiture, un « e » devant
    'peugeot-208': ['e-208'], 'peugeot-2008': ['e-2008'], 'peugeot-308': ['e-308'], 'peugeot-3008': ['e-3008'], 'peugeot-5008': ['e-5008'], 'peugeot-408': ['e-408'], 'peugeot-rifter': ['e-Rifter'],
    'citroen-c3': ['ë-C3'], 'citroen-c3-aircross': ['ë-C3 Aircross'], 'citroen-c4': ['ë-C4'], 'citroen-c4-x': ['ë-C4 X'], 'citroen-berlingo': ['ë-Berlingo'], 'vw-golf': ['e-Golf'], 'kia-niro': ['e-Niro'], 'kia-soul': ['e-Soul'],
    /* Point 38 (25/12) : les anciennes. Leur nom de fiche en couvre souvent deux (« TR2 / TR3 »), et la rue dit la version. */
    'peugeot-j5': ['Talbot|Express'], 'renault-8-10': ['8', '10', '8 Major', '10 Major', '8S'], 'renault-15-17': ['15', '17', '15 TL', '17 TS', '17 TL', '17 Gordini'], 'renault-9-11': ['9', '11', '9 Turbo', '11 Turbo'],
    'renault-caravelle': ['Floride', 'Caravelle', 'Floride S'], 'renault-express': ['Extra', 'Rapid'], 'citroen-ln': ['LN', 'LNA'], 'citroen-5hp': ['5HP', '5 HP', 'Type C', 'Trèfle', '5HP Trèfle', '5 CV Trèfle'], 'citroen-rosalie': ['Rosalie 8', 'Rosalie 10', 'Rosalie 15'],
    'simca-1501': ['1300', '1500', '1301', '1501', '1301 Special', '1501 Special'], 'simca-vedette': ['Chambord', 'Versailles', 'Vedette Chambord', 'Vedette Versailles', 'Beaulieu', 'Trianon', 'Régence', 'Présidence', 'Marly'],
    'simca-1307': ['1307', '1308', '1309', 'Talbot|1510', 'Talbot|Solara', 'Talbot|1307', 'Chrysler|1307', 'Chrysler|Alpine'], 'talbot-horizon': ['Simca|Horizon', 'Chrysler|Horizon'], 'talbot-sunbeam-lotus': ['Lotus|Sunbeam', 'Lotus|Sunbeam Lotus', 'Sunbeam|Lotus'],
    'matra-djet': ['Jet', 'Bonnet|Djet', 'René Bonnet|Djet'], 'pgo-speedster': ['Speedster', 'Speedster II', 'Cévennes'],
    'triumph-tr3': ['TR2', 'TR3', 'TR3A', 'TR3B'], 'triumph-tr4': ['TR4', 'TR4A', 'TR5', 'TR250'], 'triumph-tr7': ['TR7', 'TR8'], 'mg-t-type': ['TC', 'TD', 'TF', 'TC Midget', 'TD Midget', 'TF Midget', 'T-Type', 'TF 1500', 'TA', 'TB'], 'mg-f': ['MGF', 'F', 'TF', 'TF 135', 'TF 160'],
    'austin-healey-sprite': ['Frogeye', 'Frogeye Sprite', 'Bugeye', 'Bugeye Sprite', 'Austin|Healey Sprite'], 'jaguar-xk150': ['XK140', 'XK150', 'XK 150 S', 'XK 140'], 'jaguar-xj': ['XJ6', 'XJ8', 'XJ12', 'XJ40', 'XJR', 'X300', 'X308', 'X350', 'Sovereign', 'Daimler|Sovereign', 'Daimler|Double Six', 'Daimler|Super V8', 'Daimler|XJ40'], 'aston-v8': ['AMV8', 'V8 Saloon'],
    'ford-cortina': ['Lotus Cortina', 'Lotus|Cortina', 'Cortina GT', 'Cortina 1600E'], 'ford-escort': ['Escort XR3', 'Escort XR3i', 'Escort RS2000', 'Escort RS 2000', 'Escort RS1600', 'Escort RS1800', 'Escort Mexico', 'Escort RS Turbo', 'Escort Mk1', 'Escort Mk2', 'Escort RS 1600i'], 'ford-sierra': ['Sierra XR4i', 'Sierra XR4x4'],
    'rover-sd1': ['3500 SD1', '3500', '2600', 'Vitesse', '3500 Vitesse', 'SD1 Vitesse'], 'rover-p6': ['2000', '2200', '2000 TC', '3500', 'P6B', '3500 S', 'P6 3500'], 'rover-200-25': ['200', '25', '211', '214', '216', '218', '220', '214 Si', 'Streetwise'],
    'morris-minor': ['Minor 1000', 'Minor Traveller'], 'austin-metro': ['Mini Metro', 'MG|Metro', 'MG|Metro Turbo', 'Rover|Metro', 'Rover|100', 'Rover|114', 'Rover|111'], 'sunbeam-tiger': ['Alpine', 'Tiger'], 'rr-silverspirit': ['Silver Spirit', 'Silver Spur'],
    'tvr-tuscan': ['Tuscan Speed Six'], 'bentley-turbo-r': ['Turbo RT'], 'ac-cobra': ['Cobra 289', 'Cobra 260', 'Shelby|Cobra', 'Shelby|Cobra 289', 'Shelby|Cobra 260'],
    'alfa-giulia-105': ['Giulia Super', 'Giulia TI', 'Giulia 1300', 'Giulia 1600', 'Giulia Nuova Super', 'Giulia 1600 TI', 'Giulia 1300 TI'], 'alfa-giulietta-1954': ['Giulietta Sprint', 'Giulietta Spider', 'Giulietta Berlina', 'Giulietta Sprint Speciale', 'Giulietta Sprint Veloce', 'Giulietta SZ', 'Giulietta SS', 'Giulia Sprint Speciale', 'Giulia SS'],
    'alfa-sprint-gt': ['Giulia GT', 'GT Junior', '1300 GT Junior', '1600 GT Junior', 'GT 1300 Junior', 'GT 1600 Junior', '1750 GTV', '2000 GTV', '1750 GT Veloce', '2000 GT Veloce', 'GTA', 'Giulia GTA', 'Giulia Sprint GTA', 'GTA 1300 Junior', 'GTV 2000', 'GTV 1750', 'Giulia Sprint GTV', 'Giulia GTV', 'Giulia Sprint'],
    'alfa-gtv6': ['Alfetta GT', 'Alfetta GTV', 'Alfetta GTV6', 'GTV6 2.5'], 'fiat-124-spider-1966': ['124 Sport Spider', '124 Abarth', '124 Abarth Rally', 'Abarth|124 Abarth Rally'], 'fiat-124-spider-2016': ['Abarth|124 Spider'], 'fiat-1100': ['1100 D', '1100 R', '1100/103'], 'fiat-dino': ['Dino Spider', 'Dino Coupé', 'Dino 2400'],
    'lancia-beta': ['Beta HPE', 'HPE', 'Trevi', 'Trevi Volumex', 'Beta Trevi', 'Beta Coupé', 'Beta Spider'], 'lancia-y10': ['Autobianchi|Y10'], 'ferrari-328': ['328', '328 GTB', '328 GTS'], 'ferrari-275': ['275', '275 GTB', '275 GTS', '275 GTB/4', '275 GTB4'], 'ferrari-250-lusso': ['250 Lusso', '250 GT Berlinetta Lusso', '250 GTL', '250 GT/L'],
    'ferrari-250-swb': ['250 SWB', '250 GT Berlinetta SWB', '250 GT Berlinetta passo corto'], 'ferrari-456': ['456', '456 GTA', '456M', '456M GT'], 'ferrari-575m': ['575M', '575', '575M Superamerica', 'Superamerica'], 'ferrari-612': ['612'], 'ferrari-308gt4': ['308 GT4', '208 GT4', 'Dino 208 GT4', 'Dino|308 GT4', 'Dino|208 GT4'],
    'lambo-urraco': ['Urraco P250', 'Urraco P300'], 'maserati-ghibli-1967': ['Ghibli SS'], 'maserati-4200': ['4200 GT', '4200', 'Coupé', 'Spyder', 'GranSport', 'Coupé 4200', 'Coupé Cambiocorsa', 'Spyder Cambiocorsa'],
    'mercedes-w114': ['W114', 'W115', 'Strich-Acht', '230.4', '230.6', '250 CE', '250 C', '200 (W115)', '200 D (W115)', '220 (W115)', '220 D (W115)', '240 D (W115)', '230 (W114)', '250 (W114)', '280 (W114)', '280 C (W114)', '280 CE (W114)', '280 E (W114)'], 'mercedes-w108': ['W108', 'W109', '300 SEL 6.3', 'Classe S (W108)', '250 S', '250 SE', '280 S (W108)', '280 SE (W108)', '280 SEL (W108)', '280 SE 3.5 (W108)', '300 SEL (W109)'], 'mercedes-w111-coupe': ['220 SE Coupé', '250 SE Coupé', '280 SE Coupé', '280 SE 3.5 Coupé', '220 SE Cabriolet', '250 SE Cabriolet', '280 SE Cabriolet', '280 SE 3.5 Cabriolet', 'W111 Coupé', 'W112 Coupé', '280 SE 3.5 (W111)'],
    'mercedes-ponton': ['Ponton', '180 Ponton', '190 Ponton', '220 S Ponton', '219', 'W120', 'W180', '180', '180 D', '220 S (W180)', '220 SE (W128)'], 'mercedes-slc-c107': ['280 SLC', '350 SLC', '380 SLC', '450 SLC', '500 SLC', 'C107'],
    'bmw-02': ['2002', '1602', '1502', '1802', '2002 tii', '2002 ti', '1600-2', '2002 Touring', '1600', '1600 ti', '2000 tii Touring', '2000 Touring'], 'bmw-e9': ['2800 CS', '3.0 CS', '3.0 CSi', '2500 CS', '2.5 CS', 'E9'], 'nsu-tt': ['Prinz', 'TT', 'TTS', '1000 TT', '1200 TT', 'Prinz TT', 'Prinz TTS', 'TT 1200', '1200 C', '1200'], 'opel-monza': ['Senator', 'Monza', 'Senator B'], 'opel-kadett': ['Kadett GT/E', 'Kadett GTE'],
    'vw-type3': ['Type 3', '1500', '1600', '1600 TL', '1600 Variant', '1500 Variant', '1600 L', '1500 S', 'Squareback', 'Notchback'], 'vw-kubelwagen': ['Kübelwagen', 'Type 82', 'Typ 82'], 'audi-cabriolet-89': ['80 Cabriolet'], 'messerschmitt-kr200': ['Kabinenroller', 'KR201', 'KR175', 'KR 200'], 'amphicar-770': ['Amphicar'], 'porsche-904': ['904', '904 GTS', 'Carrera GTS 904'],
    'jeep-willys': ['Willys', 'MB', 'Willys|MB', 'Willys|Jeep', 'Willys|Jeep MB', 'Willys|Willys MB', 'Ford|GPW', 'Hotchkiss|M201'], 'jeep-cj': ['CJ', 'CJ-5', 'CJ-7', 'CJ-6', 'CJ-8'], 'jeep-wagoneer': ['Wagoneer', 'Grand Wagoneer'], 'dodge-super-bee': ['Super Bee', 'Coronet', 'Coronet R/T', 'Coronet Super Bee'],
    'chevrolet-3100': ['Advance Design'], 'ford-v8-1932': ['Model B', 'Model 18', 'Deuce', 'Deuce Coupe', 'V8 1932'], 'ford-fairlane': ['Fairlane 500', 'Skyliner', 'Fairlane 500 Skyliner', 'Fairlane Crown Victoria', 'Crown Victoria Skyliner'], 'cadillac-fleetwood': ['Fleetwood Brougham', 'Sixty Special', 'Fleetwood Sixty Special', 'Brougham'],
    'chrysler-voyager': ['Voyager', 'Grand Voyager', 'Lancia|Voyager', 'Plymouth|Voyager', 'Town & Country', 'Dodge|Caravan', 'Dodge|Grand Caravan'], 'chrysler-300c': ['300'], 'chrysler-300-letter': ['C-300', '300B', '300D', '300E', '300F', '300G', '300H', '300J', '300K', '300L'], 'studebaker-champion': ['Champion Starlight', 'Starlight', 'Commander', 'Starliner'],
    'volvo-pv544': ['PV444', 'PV544', '544', '444'], 'volvo-140': ['140', '142', '144', '145'], 'volvo-340': ['340', '343', '345', '360'], 'volvo-740': ['740', '760', '744', '745', '765'], 'volvo-940': ['940', '960', '944', '945', '964', '965'], 'skoda-120': ['105', '120', '125', '130', '135', '136', 'Estelle', '136 Rapid', '130 Rapid', '135 Rapid'], 'lada-samara': ['2108', '2109'],
    // la même carrosserie sous un autre chiffre, ou l'autre nom d'un même modèle
    'datsun-240z': ['260Z', '280Z', 'Fairlady Z', 'Nissan|240Z', 'Nissan|260Z', 'Nissan|280Z', 'Nissan|Fairlady Z'], 'nissan-silvia-s13': ['200SX (S13)', '240SX (S13)'], 'nissan-silvia-s14': ['200SX (S14)', '240SX (S14)'], 'toyota-mr2': ['MR-S', 'MR2 Roadster'], 'dacia-1300': ['1310', '1410', 'Denem'],
    // un seul modèle de ce nom : la rue laisse tomber « Spyder », « Hybrid » ou « AMG »
    'mercedes-sls': ['SLS'], 'citroen-traction': ['Traction', '11 BL', '11 B', '11 Légère', '15 Six', '7C'], 'porsche-918': ['918'], 'porsche-919': ['919'], 'porsche-550': ['550'], 'toyota-ts050': ['TS050'], 'toyota-gr010': ['GR010'], 'audi-r10-tdi': ['R10'], 'isuzu-117': ['117'],
    'bmw-1m': ['1M', '1 Series M Coupé', '1 Series M', 'Série 1 M', 'Série 1 M Coupé'], 'alfa-duetto': ['Duetto', 'Spider', 'Spider 1600', 'Spider 1750', 'Spider Veloce', 'Spider 2000', 'Spider 2000 Veloce', 'Spider Série 2', 'Spider Série 3', 'Spider Série 4', 'Spider Aerodinamica', 'Spider Coda Tronca', 'Coda Tronca', 'Spider Quadrifoglio Verde', 'Spider Junior'], 'renault-spider': ['Spider'], 'shelby-daytona-coupe': ['Daytona', 'Cobra Daytona'], 'ferrari-scuderia-spider-16m': ['16M', 'Scuderia 16M'], 'audi-s1-e2': ['S1 E2', 'Quattro S1 E2']
  };

  /* Faux amis : des voitures réelles, absentes du catalogue, dont le nom contient celui d'une fiche de la même marque. Jamais d'office,
     finition comprise (« Almera Tino 2.2 dCi ») : au plus une piste. Le jour où l'une d'elles entre au catalogue, sa fiche porte ce nom et
     la ligne ne sert plus. */
  const FAUX_AMIS = ['jeep|cherokee kl', 'ford|transit courier', 'ford|tourneo courier', 'ford|maverick hybrid', 'ford|maverick tremor', 'ford|maverick lariat', 'ford|maverick xlt', 'ford|maverick grabber', 'ferrari|488 gte', 'reliant|scimitar ss1', 'audi|s1 hoonitron', 'mercedes benz|c 111', 'mazda|xedos 9', 'bmw|319', 'bmw|321', 'bmw|326', 'bmw|327', 'renault|5 turbo 3e', 'skoda|130 rs', 'alfa romeo|6c', 'opel|ampera e', 'lexus|gs f', 'hyundai|s coupe', 'hyundai|scoupe',
    'audi|s6 e tron', 'toyota|proace max', 'nissan|almera tino', 'triumph|spitfire gt6', 'renault|clio maxi', 'renault|5 maxi turbo', 'peugeot|106 maxi', 'citroen|saxo kit car', 'volkswagen|polo classic', 'chevrolet|captiva sport',
    /* Les Falcon australiennes, série par série, sauf la XB qui a sa fiche : ce ne sont pas des Falcon américaines. */
    ...'xk xl xm xp xr xt xw xy xa xc xd xe xf ea eb ed ef el au ba bf fg gt gtho xr6 xr8 ute'.split(' ').map(x => 'ford|falcon ' + x)];
  const PIEGES = FAUX_AMIS.map(x => x.split('|'));

  /* Les versions de course (25/12). « C4 WRC » devenait d'office la C4, « 720S GT3 » la 720S, « i30 N TCR » l'i30 N : ce ne sont ni les mêmes
     masses, ni les mêmes moteurs, ni la même rareté (CONTRATS.md §4.5). La fiche doit donc porter le mot elle aussi (« M4 GT3 », « 911 GT3 »),
     sinon elle reste une piste. « Cup » n'en est une que seul : « Mégane RS 265 Cup » est une voiture de route, à châssis Cup. « R5 » est une
     Renault, et partout ailleurs une catégorie de rallye. */
  const COURSE = /^(?:wrc|gt3|gt4|gte|gtlm|lms|lmp[123]?|lmh|lmdh|tcr|rally[12345]|s2000|dtm|r5)$/;
  const motRS = (x) => /^rs(?:\d{3})?$/.test(x);            // « RS », ou soudé à sa puissance (« rs265 »)
  const motsDeCourse = (marque, texte) => { const mots = texte.split(' '); return mots.filter((m, i) => (COURSE.test(m) && !(m === 'r5' && marque === 'renault')) || (m === 'cup' && i && !mots.some(x => motRS(x) || /^\d{3}$/.test(x)))); };

  /* Mots qui ne désignent pas une AUTRE voiture : carrosserie, énergie, transmission, allure. Ils comptent peu (mais comptent :
     « 406 Coupé » reste distinct de « 406 »). Avant le 25/12, « Sportback » pesait autant que « A3 », et une A3 Sportback
     hésitait avec une S1 Sportback. */
  const POIDS_LEGER = 0.15;
  const MOTS_LEGERS = ['sportback avant allroad touring tourer tourisme sports break estate wagon sw variant cabriolet cabrio convertible decapotable roadster spyder spider coupe',
    'shooting brake berline sedan saloon limousine hatch hatchback portes places hybrid hybride phev electric electrique ev bev facelift phase generation gen pack edition competition amg',
    'stline sline rline rsline gtline gsline amgline nline frline msport grsport crosscountry',
    'v6 v8 v10 v12 quattro xdrive sdrive 4motion 4matic awd 4wd tdi tsi tfsi fsi dci hdi bluehdi puretech tce cdti cdi crdi tdci ecoboost multijet jtdm skyactiv',
    /* Les châssis de la Série 3 et de la Série 5 : un détail (« M3 E46 »), ou le nom de la rue quand ils sont seuls (« E46 »). */
    'e21 e30 e36 e46 e90 e91 e92 e93 f30 f31 g20 g21 e28 e34 e39 e60 e61 g30 g31'];
  const LEGERS = new Set(MOTS_LEGERS.join(' ').split(' '));

  /* --------------------------------------------------------------------
     OUTILS TEXTE
     -------------------------------------------------------------------- */

  /* Identique à normalizeText() d'index.html : accents retirés, minuscules,
     tout ce qui n'est pas alphanumérique devient une espace. Dupliqué ici
     À DESSEIN — le module doit rester autonome et testable sans index.html.
     Si l'un des deux change, le banc le verra. */
  function normaliser(s) {
    return (s == null ? '' : String(s))
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // accents combinants, écrits en échappements : invisibles tapés tels quels
      .toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function bigrammes(s) {
    const out = [];
    for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
    return out;
  }

  /* Coefficient de Dice sur bigrammes : tolérant aux fautes de frappe et aux
     variations de format (« 911 GT3 » / « 911GT3 »), ce qu'une égalité
     stricte ne serait pas. */
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const ba = bigrammes(a), bb = bigrammes(b);
    if (!ba.length || !bb.length) return 0;
    const compte = new Map();
    for (const g of ba) compte.set(g, (compte.get(g) || 0) + 1);
    let communs = 0;
    for (const g of bb) { const n = compte.get(g); if (n > 0) { communs++; compte.set(g, n - 1); } }
    return (2 * communs) / (ba.length + bb.length);
  }

  /* --------------------------------------------------------------------
     FORMES — un nom de modèle, prêt à être comparé
     --------------------------------------------------------------------
     Les mêmes règles pour la réponse de l'IA et pour le catalogue, sinon l'une des deux ne retrouverait plus l'autre :
     « C-Class » = « Classe C », « 3 Series » = « Série 3 », « RS 6 » = « RS6 », « R.S. » = « RS », « 220 d » = « 220d »,
     « S line » / « R-Line » / « GR Sport » = une allure, pas une version sportive. Ce qui est entre parenthèses (« (E30) »,
     « (Nuova) ») précise sans distinguer : léger. */
  const decimales = (brut) => String(brut == null ? '' : brut).replace(/(^|\D)(\d)[.,](?=\d)/g, '$1$2v');      // « 1.9 » en un seul mot : « Golf 1.9 TDI » n'est pas la Golf 1 (mais « 991.2 » reste une 991)
  function ecrire(brut) {
    return normaliser(decimales(brut).replace(/([A-Za-z])\.(?=[A-Za-z]\b)/g, '$1'))
      .replace(/\b(\d) (?:series|serie|reihe)\b|\b(\d) ?er\b/g, 'serie$1$2').replace(/\bseries? (\d)\b/g, 'serie$1')
      .replace(/\b([a-z]) (?:class|klasse)\b/g, 'classe$1').replace(/\bclasse? ([a-z])\b/g, 'classe$1')
      .replace(/\b(st|s|r|rs|gt|gs|amg|n|fr) line\b/g, '$1line').replace(/\b(m|gr) sport\b/g, '$1sport').replace(/\bcross country\b/g, 'crosscountry')
      .replace(/\b(\d{3}) ([dei])\b/g, '$1$2').replace(/\b(super) ?cinq\b/g, '$1 5');
  }
  const GAMME = /^(?:serie\d|classe[a-z])$/;                // « Série 5 », « Classe A » : une gamme, qui peut précéder le vrai nom (« Classe A 45 S »)
  /* Génération, cylindrée, année : après le nom, jamais une autre voiture (« Golf 7 », « Clio IV », « 1.9 », « 1994 »). En tête, si : « 5 E-Tech », « 2008 ». */
  const RANG = /^(?:[1-9]|i{1,3}|iv|vi{0,3}|mk\d|\dv\d|(?:19|20)\d\d)$/;
  const ORDRE = /^\d{3} (?:c|t)?e$/;                       // « 300 E », « 300 CE » (une W124) n'est pas « E 300 » (une Classe E) : ici, l'ordre des mots compte
  /* « 180 », « 1300 », « 280 SE » : beaucoup d'anciennes ne s'appellent que par un nombre. En tête, c'est leur nom ; après un autre nom, c'est un moteur
     (« Classe A 180 » n'est pas la 180 de 1953, ni « Golf 1300 » une Coccinelle). Une carrosserie peut le précéder (« Break 504 »). */
  const NOMBRE = /^\d{2,4}(?: ?[a-z]{1,3}){0,2}$/;
  const malPlace = (q, e) => { const mots = q.split(' '), i = mots.indexOf(e.split(' ')[0]); return i > 0 && !mots.slice(0, i).every(m => LEGERS.has(m) || /^types?$|^typ$/.test(m)); };
  const ANCIENNE_MERCEDES = /^\d{3} ?(?:s|sl|slc|se|sel|sec|c|ce|cd|t|te|td)\b/;      // « Classe S 280 SE » est une 280 SE ; « Classe C 220 d », une Classe C
  const souder = (s) => s.replace(/\b([a-z]{1,2}) (\d{1,3}[a-z]{0,2})\b/g, '$1$2');
  function forme(texte, entreParentheses, reponse, double) {      // `reponse` : le nom vient de l'IA. Dans une FICHE, le chiffre fait partie du nom (« Model 3 », « 9-3 »)
    const mots = new Map(), details = (entreParentheses || '').split(' ').filter(m => m && !texte.split(' ').includes(m)); let poids = 0; const fort = [];
    for (const m of texte.split(' ')) if (m && !mots.has(m)) { const p = LEGERS.has(m) || (reponse && mots.size && RANG.test(m)) ? POIDS_LEGER : 1; mots.set(m, p); poids += p; if (p === 1) fort.push(m); }
    const ordre = ORDRE.test(texte), cle = ordre || /^[a-z]{1,2} \d{3}$/.test(texte) ? texte : [...mots.keys()].sort().join(' '); for (const m of details) { mots.set(m, POIDS_LEGER); poids += POIDS_LEGER; }
    return { texte, ordre, nombre: NOMBRE.test(texte), serre: double ? texte : texte.replace(/ /g, ''), cle, plein: details.length ? [...mots.keys()].sort().join(' ') : '', fort: fort.join(' '), mots, poids, details };
  }
  const PRECISION = /\([^)]*\)|«[^»]*»/g;                   // « M3 (E30) », « 365 GTB/4 « Daytona » » : la génération ou le surnom, que la rue dit ou ne dit pas
  const DOUBLE = / \/ /;                                     // « 9 / 11 », « TR2 / TR3 » : deux noms côte à côte. Collés, ils en feraient un troisième (« 911 »)
  /* Un nom → une ou deux formes : telle quelle, et lettres soudées aux chiffres (« SL 500 » ne doit pas devenir seulement « sl500 »). */
  function formes(nom, reponse) {
    const n = String(nom == null ? '' : nom), hors = n.replace(PRECISION, ' '), dans = (n.match(PRECISION) || []).join(' ');
    const t = ecrire(hors), p = ecrire(dans); if (!t) return p ? [forme(p, '', reponse)] : [];
    const s = souder(t), double = DOUBLE.test(hors); return s === t ? [forme(t, p, reponse, double)] : [forme(t, p, reponse, double), forme(s, p, reponse, double)];
  }

  function marqueNormalisee(brut) {
    const n = normaliser(brut);
    return ALIAS_MARQUE[n] || n;
  }

  /* --------------------------------------------------------------------
     SCORE CATALOGUE — ressemblance PURE, sans la confiance de l'IA
     --------------------------------------------------------------------
     C'est la séparation demandée : ce nombre ne dit QUE « ce texte
     ressemble-t-il à cette entrée du catalogue ». Il reste valable même si
     la devinette vient d'ailleurs que de l'IA (saisie manuelle, import).

     La marque MODULE le score au lieu de s'y ajouter. Un bonus additif
     (l'ancienne mécanique) permettait à une bonne marque de rattraper un
     modèle qui ne correspondait pas ; une modulation garde la marque
     décisive sans jamais lui laisser inventer une correspondance. */
  /* Fiche → ses noms préparés, une fois pour toutes : le catalogue ne change pas pendant une analyse. */
  const PREPAREES = new WeakMap();
  function nomsPrepares(entree) {
    let l = PREPAREES.get(entree);
    if (!l) {
      l = [{ marque: marqueNormalisee(entree.brand), formes: formes(entree.model) }];
      for (const nom of AUTRES_NOMS[entree.id] || []) { const i = nom.indexOf('|'); l.push({ marque: i < 0 ? l[0].marque : marqueNormalisee(nom.slice(0, i)), formes: formes(nom.slice(i + 1)) }); }
      PREPAREES.set(entree, l);
    }
    return l;
  }

  /* La réponse de l'IA → ses lectures possibles. Marque répétée dans le modèle (« Renault 4L » chez Renault) ; motorisation à la
     place du nom chez BMW et Mercedes (« 320d » = une Série 3, « A 180 » = une Classe A), lue avec une décote : si le catalogue
     a une fiche à ce nom exact (330e, C63), c'est elle qui gagne. */
  const DECOTE_SERIE = 0.88, DECOTE_R = 0.9, MERCEDES = ALIAS_MARQUE.mercedes, GENERATION_911 = /^(?:964|993|996|997|991|992)$/;
  function lectures(marque, modele) {
    const l = formes(modele, true).map(f => ({ f, k: 1 }));
    if (marque) for (const m of ecrituresMarque(marque).noms) for (const { f } of [...l]) if (f.texte.startsWith(m + ' ')) l.push(...formes(f.texte.slice(m.length + 1), true).map(g => ({ f: g, k: 1 })));      // la marque répétée, même en abrégé : « Mercedes C 220 d »
    for (const { f } of [...l]) {
      const [tete, ...suite] = f.texte.split(' '), lire = (mots, k = 1) => l.push({ f: forme(mots.join(' '), '', true), k }); let m = null;
      if (marque === 'renault' && (m = /^r(\d{1,2})$/.exec(tete))) lire([m[1], ...suite], DECOTE_R);      // « R5 Turbo » = la 5 Turbo, pas la 5. La « R25 (F1) » garde la priorité sur son propre nom
      if (marque === MERCEDES && (m = /^classe([a-z])$/.exec(tete)) && /^\d{2,3}$/.test(suite[0] || '')) lire([m[1] + suite[0], ...suite.slice(1)]);      // « Classe A 45 S » = la A45 S
      if (GAMME.test(tete) && suite.some(x => !LEGERS.has(x) && !RANG.test(x)) && (!/^\d{2,3}[a-z]{0,3}$/.test(suite[0]) || ANCIENNE_MERCEDES.test(suite.join(' ')))) lire(suite);      // la gamme, puis la voiture : « Série 5 M5 », « Classe G G63 »
      if (marque === 'porsche' && GENERATION_911.test(tete)) lire(['911', ...suite]);      // code de génération = une 911
      if (marque === 'bmw' && (m = /^m?([1-8])[1-6]\d[a-z]{0,3}$/.exec(tete))) lire(['serie' + m[1], ...suite], DECOTE_SERIE);
      if (marque === MERCEDES && (m = /^([abcegsv])\d{2,3}[a-z]{0,2}$/.exec(tete))) lire(['classe' + m[1], ...suite], DECOTE_SERIE);
    }
    /* Une voiture que nous n'avons pas, reconnue dans la réponse (voir `FAUX_AMIS`) : aucune autre fiche ne sort d'office. */
    const [, piege = ''] = PIEGES.find(([mq, nom]) => (!marque || mq === marque) && l.some(({ f }) => [f.texte, f.fort].some(t => ` ${t} `.includes(` ${nom} `)) || f.serre === nom.replace(/ /g, ''))) || [];      // `fort` : « A6 Avant e-tron » cache « A6 e-tron »
    const pieges = piege ? [piege] : [...new Set(l.flatMap(({ f }) => motsDeCourse(marque, f.texte)))];
    return Object.assign(l.filter(x => !piege || x.k !== DECOTE_SERIE).map(x => ({ ...x, pieges })), { annees: anneesDites(modele) });      // « BMW 327 » (1937), « C 111 » : absentes, et la gamme ne les rattrape pas
  }

  /* Une année écrite dans la réponse (« Ghibli 1967 », « C4 1928 »), hors du nom lui-même (« 2008 », « 2002 tii »). Une fiche dont les millésimes
     l'excluent, à un an près, n'est pas cette voiture-là : une piste, jamais d'office. */
  function anneesDites(brut) { const n = String(brut == null ? '' : brut).trim(); return [...n.matchAll(/(?:^|[^\d.,])((?:19|20)\d\d)(?!\d)/g)].filter(m => m.index > 0).map(m => +m[1]); }
  function millesimes(entree) { const m = /^(\d{4})(–(\d{4})?)?/.exec(String(entree.yr || '')); return m && [+m[1], m[3] ? +m[3] : m[2] ? Infinity : +m[1]]; }
  function horsEpoque(entree, annees) {
    const m = millesimes(entree); if (!m || !annees.length) return false;
    const nom = [entree.model, ...(AUTRES_NOMS[entree.id] || [])].flatMap(n => ecrire(n.slice(n.indexOf('|') + 1)).split(' ')), dites = annees.filter(a => !nom.includes(String(a)));      // autres noms compris : « Spider 2000 Veloce », « GT 1900 » disent une cylindrée
    return dites.length > 0 && dites.every(a => a < m[0] - 1 || a > m[1] + 1);
  }

  /* Un mot de la fiche que la réponse ne dit pas, même léger, interdit de trancher : la consigne demande à l'IA la déclinaison.
     Si elle répond « Lancer », ce n'est pas la Lancer Evolution ; « Porsche 718 » n'est pas la Boxster Spyder. La fiche
     reste proposée comme une PISTE (sous `SEUILS.sur`), le joueur choisit. Quand le nom court désigne bien la voiture (« SLS », « 918 »),
     il se déclare dans `AUTRES_NOMS`. Avant le 25/12, 23 voitures absentes du catalogue passaient pour une plus rare. */
  const plafonner = (base) => Math.min(base, 0.50 + 0.04 * base);      // jamais 0,55, mais l'ordre des pistes est gardé
  /* Précision entre parenthèses que l'autre côté ne dit pas : « M3 » est la M3, avant d'être la « M3 (E30) ». */
  const DECOTE_DETAIL = 0.88;
  /* Un mot léger que la fiche a et que la réponse n'a pas coûte plus qu'il ne pèse : entre deux pistes, la fiche au nom le plus court passe devant. */
  const COUT_LEGER = 0.35;
  /* Une ressemblance, même forte, reste derrière un nom identique ; au-delà, un écart infime garde l'ordre (« Clio V6 Trophy » : la Clio V6, puis la Clio). */
  const MIEUX_PARTIEL = 0.88;
  /* Recouvrement des MOTS, mesuré dans les deux sens, parce que Dice seul ne suffit pas : « 911 GT3 » et « 911 GT3 RS » se
     ressemblent énormément en bigrammes, et ce sont deux voitures. Un seul sens ne suffit pas non plus (deux cas opposés) :
       · la part de la FICHE retrouvée dans la réponse sépare « 911 Carrera » de « 911 Carrera S » ;
       · la part de la RÉPONSE expliquée par la fiche garde la Giulia pour « Giulia 2.2 JTDm 190 » : une IA précise n'est pas punie.
     La première pèse plus lourd (0,65) : la fiche est la forme courte et canonique, la réponse est du texte libre qui déborde.
     → { score, dits } : `dits` = ce que la fiche explique de la réponse. `nom`, les mots de son nom ; `tout`, avec ses précisions entre
     parenthèses ; `fort`, sans les mots légers ; `complet`, son nom y est en entier ; `flou`, il manque sa précision (« (R35) ») ; `identique`,
     il n'y a rien d'autre ; `lu`, la lecture suivie ; `deduit`, un nom que la réponse n'écrit pas (« A 35 » lu Classe A). Voir `rapprocher`. */
  const IDENTIQUE = { nom: [], fort: [], tout: [], serre: '', complet: true, flou: false, identique: true }, MEMES_MOTS = 0.9;
  function comparer(q, e, pieges) {
    let vuFiche = 0, vuReponse = 0, poids = e.poids, manque = false; const dits = { nom: [], fort: [], tout: [], serre: e.serre, lu: q.texte, complet: false, flou: false, identique: false };
    for (const [m, p] of e.mots) {
      const x = q.mots.get(m);
      if (x) { vuFiche += p; vuReponse += x; dits.tout.push(m); if (!e.details.includes(m)) dits.nom.push(m); if (x === 1 && p === 1) dits.fort.push(m); }
      else { if (e.details.includes(m)) dits.flou = true; else manque = true; if (p < 1) poids += COUT_LEGER; }
    }
    if (q.texte === e.texte || q.serre === e.serre) {      // la « M3 (E30) » n'est pas tout à fait « M3 » : il manque sa précision
      dits.complet = true;
      return { score: (dits.flou ? DECOTE_DETAIL : 1) * (q.details.every(m => e.mots.has(m)) ? 1 : DECOTE_DETAIL), dits: dits.flou ? dits : IDENTIQUE };
    }
    if (q.cle === e.plein || q.cle === e.cle) return { score: MEMES_MOTS, dits: IDENTIQUE };      // les mêmes mots, autrement : « M3 E30 » = « M3 (E30) », « Golf Mk1 GTI » = « Golf GTI (Mk1) »
    if (!e.fort && !q.texte.startsWith(e.texte + ' ')) return { score: 0, dits };      // « quattro », « Coupé », « Roadster » : une fiche sans mot propre ne se reconnaît qu'en tête de la réponse (« Coupé 20V Turbo »)
    dits.complet = !manque;
    if (!vuFiche) return { score: 0, dits };                      // aucun mot commun : la ressemblance des lettres vaut 0,30 au plus, sous `SEUILS.retenu`. Quatre fiches sur cinq s'arrêtent ici
    const specificite = vuReponse / q.poids; let d = (dice(q.texte, e.texte) + dice(q.fort, e.fort)) / 2;
    /* « A1 Citycarver », « 4 GTL », « Duster Extreme » : la réponse COMMENCE par le nom de la fiche. Dice punit les noms courts
       (deux lettres pèsent peu dans dix), pas cette lecture. En tête seulement : la « Civic e:HEV » n'est pas la Honda e. */
    if (q.texte.startsWith(e.texte + ' ')) d = Math.max(d, (1 + specificite) / 2);
    const base = 0.30 * d + 0.70 * (0.65 * vuFiche / poids + 0.35 * specificite);
    if (manque || (e.ordre && !` ${q.texte} `.includes(` ${e.texte} `)) || (e.nombre && malPlace(q.texte, e.texte)) || (pieges.length && !pieges.some(p => ` ${e.texte} `.includes(` ${p} `)))) return { score: plafonner(base), dits };
    return { score: (base > MIEUX_PARTIEL ? MIEUX_PARTIEL + (base - MIEUX_PARTIEL) / 10 : base) * (dits.flou ? DECOTE_DETAIL : 1), dits };
  }

  const RIEN_DIT = { nom: [], fort: [], tout: [], serre: '', complet: false, flou: false, identique: false };
  function evaluer(qMarque, lues, entree) {
    /* Sans modèle deviné, on ne peut pas trancher entre les dizaines d'entrées d'une même marque : on plafonne bas plutôt
       que de désigner arbitrairement l'une d'elles. */
    if (!lues.length) return { score: qMarque ? dice(qMarque, marqueNormalisee(entree.brand)) * 0.30 : 0, dits: RIEN_DIT };
    let mieux = { score: 0, dits: RIEN_DIT };
    for (const nom of nomsPrepares(entree)) {
      /* La marque MODULE. Une autre marque (moins de 60 % de ressemblance, donc pas une faute de frappe) ne peut plus atteindre
         le seuil : « Smart #1 » devenait une Polestar 1. Marque non donnée : légère décote, pas une exclusion. */
      const sim = !qMarque ? null : qMarque === nom.marque ? 1 : dice(qMarque, nom.marque), autre = sim !== null && sim < 0.6, k = sim === null ? 0.85 : autre ? 0.5 : 0.55 + 0.45 * sim;
      if (k <= mieux.score) continue;
      for (const { f, k: decote, pieges } of lues) {
        if (autre && (f.serre.length < 3 || GAMME.test(f.texte.split(' ')[0]))) continue;      // « MG 5 » n'est pas une piste vers la Renault 5, ni une BMW Série 3 vers une Land Rover Series III : une gamme est propre à sa marque
        for (const e of nom.formes) { const r = comparer(f, e, pieges), x = r.score * decote * k; if (x > mieux.score) mieux = { score: x, dits: decote < 1 ? { ...r.dits, deduit: true } : r.dits }; }
      }
    }
    return mieux.score > SEUILS.retenu && horsEpoque(entree, lues.annees) ? { score: plafonner(mieux.score), dits: { ...mieux.dits, identique: false, avant: mieux.score } } : mieux;      // `avant` : ce qu'elle valait sans l'année
  }
  function scoreCatalogue(marque, modele, entree) { const m = marqueNormalisee(marque); return evaluer(m, lectures(m, modele), entree).score; }

  /* Une réponse sans marque l'a souvent dans le nom (« Audi A3 »), et le joueur la tape devant ou derrière (« 208 peugeot ») :
     → les lectures possibles, la réponse telle quelle d'abord. */
  const MARQUES = new WeakMap();
  function lireMarque(d, catalogue) {
    if (d.brand || !d.model) return [d];
    let connues = MARQUES.get(catalogue); if (!connues) MARQUES.set(catalogue, connues = [...new Set([...Object.keys(ALIAS_MARQUE), ...catalogue.map(c => normaliser(c && c.brand))])].filter(Boolean));
    const q = normaliser(decimales(d.model)), l = [d];
    for (const m of connues) { if (q.startsWith(m + ' ')) l.push({ brand: m, model: q.slice(m.length + 1) }); else if (q.endsWith(' ' + m)) l.push({ brand: m, model: q.slice(0, -m.length - 1) }); }
    return l;
  }

  /* --------------------------------------------------------------------
     CONFIANCE FINALE
     --------------------------------------------------------------------
     Combinaison explicite des deux grandeurs : l'IA module, elle ne décide
     pas. Une IA à 100 % sur un modèle absent du catalogue reste plafonnée
     par son score catalogue.

     Le plancher était de 0,55 dans la mécanique historique, ce qui rendait
     la confiance de l'IA presque inopérante : au banc, une IA sûre à 5 %
     sur une Giulia parfaitement reconnue sortait encore à 0,573 et passait
     en CONFIRME. Autrement dit le doute de l'IA n'était pas transmis.
     Le plancher descend à 0,35 pour que l'intervalle utile de l'IA compte
     réellement — c'est un changement VOLONTAIRE de calibration, pas un
     réglage cosmétique : les pourcentages affichés baissent sur les
     identifications peu sûres, ce qui est précisément le but. */
  function confianceFinale(scoreCat, aiConfidence) {
    const ai = Math.max(0, Math.min(1, typeof aiConfidence === 'number' ? aiConfidence : 0.6));
    return Math.round(scoreCat * (0.35 + 0.65 * ai) * 1000) / 1000;
  }

  /* --------------------------------------------------------------------
     API PRINCIPALE
     --------------------------------------------------------------------
     devinettes : [{ brand, model, confidence }]  — sortie brute du relais IA
     options    : { catalogue, limite, seuils }

     Retour :
     {
       statut     : 'CONFIRME' | 'AMBIGU' | 'AUCUNE_CORRESPONDANCE_SURE',
       candidats  : [{ id, brand, model, aiConfidence, catalogScore,
                       finalConfidence, source }],
       marge      : number|null,   // écart entre le 1er et le 2e
       raison     : string         // pourquoi ce statut, en clair
     }

     Les candidats sont TOUJOURS renvoyés quand il y en a, même en statut
     AUCUNE_CORRESPONDANCE_SURE : l'interface peut ainsi proposer des pistes
     à l'utilisateur sans que l'application, elle, ait rien décidé. */
  function rapprocher(devinettes, options) {
    const opt = options || {};
    const seuils = Object.assign({}, SEUILS, opt.seuils || {});
    const limite = opt.limite || seuils.limite;
    const catalogue = Array.isArray(opt.catalogue) ? opt.catalogue : [];

    if (!Array.isArray(devinettes) || !devinettes.length) {
      return { statut: 'AUCUNE_CORRESPONDANCE_SURE', candidats: [], marge: null,
               raison: "aucune identification fournie par l'IA" };
    }
    if (!catalogue.length) {
      return { statut: 'AUCUNE_CORRESPONDANCE_SURE', candidats: [], marge: null,
               raison: 'catalogue vide' };
    }

    /* Une même voiture peut être atteinte par plusieurs devinettes
       (« Alfa Giulia » et « Alfa Romeo Giulia Quadrifoglio »). On garde la
       MEILLEURE confiance finale par id, jamais la somme : additionner
       récompenserait une IA bavarde plutôt qu'une IA juste. */
    const parId = new Map(), mots = new Map();

    for (const [rang, d] of devinettes.entries()) for (const { brand, model } of d ? lireMarque(d, catalogue) : []) {
      if (!brand && !model) continue;
      const qMarque = marqueNormalisee(brand), lues = lectures(qMarque, model);
      for (const entree of catalogue) {
        if (!entree || !entree.id) continue;
        const { score: scoreCat, dits } = evaluer(qMarque, lues, entree);
        if (scoreCat < seuils.retenu) continue;

        const finale = confianceFinale(scoreCat, d.confidence);
        const actuel = parId.get(entree.id);
        if (actuel && actuel.finalConfidence >= finale) continue;
        mots.set(entree.id, { ...dits, rang });
        parId.set(entree.id, {
          id: entree.id,
          brand: entree.brand,
          model: entree.model,
          aiConfidence: typeof d.confidence === 'number' ? d.confidence : null,
          catalogScore: Math.round(scoreCat * 1000) / 1000,
          finalConfidence: finale,
          source: { brand: d.brand || null, model: d.model || null, marque: brand || null }      // `marque` : celle qu'on a lue, au besoin dans le nom
        });
      }
    }

    const toutes = [...parId.values()].sort((a, b) => b.finalConfidence - a.finalConfidence); let n = limite;
    while (n < limite + 2 && toutes[n] && toutes[n].finalConfidence === toutes[0].finalConfidence) n++;      // un nom que quatre voitures portent (« Mercedes 200 ») les montre toutes
    const candidats = toutes.slice(0, n);

    if (!candidats.length) {
      return { statut: 'AUCUNE_CORRESPONDANCE_SURE', candidats: [], marge: null,
               raison: `aucune entrée du catalogue ne dépasse le seuil de ressemblance (${seuils.retenu})` };
    }

    const marge = candidats.length > 1
      ? Math.round((candidats[0].finalConfidence - candidats[1].finalConfidence) * 1000) / 1000
      : null;

    if (candidats[0].finalConfidence < seuils.sur) {
      return { statut: 'AUCUNE_CORRESPONDANCE_SURE', candidats, marge,
               raison: `meilleure confiance ${candidats[0].finalConfidence} sous le seuil de sûreté ${seuils.sur}` };
    }
    /* Entre deux lectures de la MÊME réponse, on compare ce que chaque fiche en explique ; entre deux réponses, c'est la confiance de l'IA qui parle.
       · `plus` : a explique tout ce que b explique, et un mot de son nom en plus, que b ne porte pas non plus en précision (« M3 E46 » est la M3 :
         la « M3 CSL (E46) » n'en dit pas plus). Pour contester le premier, il faut un vrai mot : ni « Coupé », ni une lettre isolée.
       · `mieux` : a porte exactement le nom de la réponse, ou l'y écrit, quand b lui ressemble ou s'en déduit (« C63 S E Performance » : la C63, pas la Classe C).
       · `deux` : la réponse contient deux noms entiers qui ne s'emboîtent pas (« Avensis Verso » : Avensis et Verso). Elle en désigne sans doute un troisième. */
    const memes = (a, b) => { const x = mots.get(a.id), y = mots.get(b.id); return x.rang === y.rang ? [x, y] : null; };
    const plus = (a, b, tous) => { const p = memes(a, b); return !!p && !p[0].identique && !p[1].identique && p[1].tout.every(m => p[0].tout.includes(m)) && (tous ? p[0].nom : p[0].fort.filter(m => m.length > 1)).some(m => !p[1].tout.includes(m)); };
    const mieux = (a, b) => { const p = memes(a, b); return !!p && ((p[0].identique && !p[1].identique) || (p[0].complet && !p[0].deduit && !!p[1].deduit)); };
    const deux = (a, b) => { const p = memes(a, b); return !!p && p[0].lu === p[1].lu && p.every((x, i) => x.complet && !x.identique && !x.deduit && x.nom.some(m => !GAMME.test(m) && !LEGERS.has(m) && !p[1 - i].serre.includes(m))); };
    /* Marge étroite, sauf si le premier explique mieux (et sans qu'il lui manque sa précision, « (GD) » par exemple) : « Range Rover Evoque II » commence aussi par « Range Rover », mais seule l'Evoque dit « Evoque ». */
    if (marge !== null && marge < seuils.marge && !(plus(candidats[0], candidats[1], true) && !mots.get(candidats[0].id).flou) && !mieux(candidats[0], candidats[1])) {
      return { statut: 'AMBIGU', candidats, marge,
               raison: `marge ${marge} entre « ${candidats[0].model} » et « ${candidats[1].model} » sous le seuil ${seuils.marge}` };
    }
    /* « Juke Nismo » : la Juke arrive en tête, mais la fiche « Juke Nismo RS » explique un mot de plus (« Nismo »), sans que la
       réponse dise « RS ». Ni l'une ni l'autre n'est sûre : on montre les deux. */
    const autre = candidats.slice(1).find(c => plus(c, candidats[0]) || (c.finalConfidence >= seuils.sur && deux(c, candidats[0])));
    if (autre) {
      return { statut: 'AMBIGU', candidats: [candidats[0], autre, ...candidats.slice(1).filter(c => c !== autre)], marge,
               raison: `« ${autre.model} » explique aussi bien la réponse que « ${candidats[0].model} »` };
    }
    /* « Clio V6 1994 » : la Clio V6 est écartée par l'année, et la Clio passerait d'office à sa place. Seule une homonyme (« Ghibli 1967 » : la
       Ghibli de 1967) peut remplacer la fiche que l'année écarte. */
    const nomNu = (id) => formes(catalogue.find(x => x.id === id).model)[0].texte, ecartee = [...mots].find(([id, d]) => d.avant > candidats[0].catalogScore && nomNu(id) !== nomNu(candidats[0].id));
    if (ecartee) return { statut: 'AMBIGU', candidats, marge, raison: `la réponse nomme « ${ecartee[0]} », que son année écarte` };
    /* « Voir les autres pistes » : à peu près à égalité, celles de la même époque d'abord. Une Giulia de 2020 se confond avec la GTAm ou la
       Quadrifoglio, pas avec le coupé Giulia Sprint GT de 1963 (25/12, le jour où les anciennes sont entrées au catalogue). */
    const vie = (c) => millesimes(catalogue.find(x => x.id === c.id)) || [0, Infinity], [debut, fin] = vie(candidats[0]);
    const proche = (c) => { const [d, f] = vie(c); return c.finalConfidence + (d <= fin && f >= debut ? 0.02 : 0); };
    return { statut: 'CONFIRME', candidats: [candidats[0], ...toutes.slice(1).sort((a, b) => proche(b) - proche(a))].slice(0, limite), marge,
             raison: marge === null
               ? `candidat unique à ${candidats[0].finalConfidence}`
               : `confiance ${candidats[0].finalConfidence}, marge ${marge} sur le suivant` };
  }

  /* --------------------------------------------------------------------
     RECHERCHE À LA MAIN (25/12)
     --------------------------------------------------------------------
     Le même problème que l'IA, au pouce : sans accent (« megane »), sans tiret (« mx5 »), dans le désordre (« 208 peugeot »),
     avec le nom de la rue (« vw », « multivan », « 4l »). Avant, l'app comparait le texte tel quel : « citroen », « skoda »
     ou « serie 3 » ne trouvaient RIEN, au Garage comme après une photo non reconnue.

     trouver(saisie, catalogue, nomAffiche) → Map id → rang (le plus petit d'abord), `null` si rien n'est saisi.
       0       le nom exact, dans n'importe quel ordre (« golf », « mx5 », « 208 peugeot »)
       0,1 à 0,45  le nom, plus un détail qui ne change pas de voiture (« clio 5 », « m3 e46 », « audi a4 avant », « c4 2020 ») ;
               le nom le plus long d'abord (« megane e-tech 2024 » : la Mégane E-Tech, puis la Mégane)
       1 à 2   tous les mots y sont, entiers ; d'autant plus loin que la fiche en dit davantage (« Golf GTI »)
       3       des débuts de mots, au fil de la frappe (« peug 20 »)
       4       un morceau de mot (« vette »)
       5       la voiture que l'IA nommerait ainsi (« 320d », « peugeot 206 cc »), la plus probable d'abord. Cherchée si rien d'autre
               ne sort, ou en complément quand plusieurs mots ne donnent aucun nom complet (« 208 gt » : la GTi, puis la 208)
     Entre deux noms exacts, le vrai nom passe devant le même à une précision près (« m3 » : la M3, puis la « M3 (E30) ») et devant
     un autre nom (« 500 » : la Fiat, puis l'Abarth) ; puis la voiture la plus courante (« gt-r » : la Nissan, puis l'Ultima).
     `nomAffiche` (facultatif) : le nom montré au joueur quand il diffère (« 3 Series » en anglais). */
  const DETAIL = (m) => LEGERS.has(m) || RANG.test(m) || m.length === 1 || m === 'tech' || /^[a-z]\d{2,3}$/.test(m) || /^(?:19|20)\d\d$/.test(m);      // carrosserie, énergie, génération (« Corsa C »), code de châssis, année
  const CODES = [[/^m?[1-8][1-6]\d[a-z]{0,3}\b/, 'bmw'], [/^(?:classe? )?[abcegsv] ?\d{2,3}\b/, 'mercedes'], [/^r\d{1,2}\b/, 'renault']], RARETES = ['courant', 'commun', 'peucommun', 'rare', 'epique', 'legendaire'];
  const DEVANT = new Map();      // marque → ses écritures (« Volkswagen », « vw »), calculées une fois pour ses quarante voitures
  function ecrituresMarque(brut) {
    let m = DEVANT.get(brut);
    if (!m) { const mq = marqueNormalisee(brut), noms = [...new Set([normaliser(brut), mq, ...Object.keys(ALIAS_MARQUE).filter(a => ALIAS_MARQUE[a] === mq && !/amg$/.test(a))])]; m = { noms, mots: noms.flatMap(x => x.split(' ')) }; DEVANT.set(brut, m); }
    return m;
  }
  const ECRITURES = new WeakMap();
  function textesDe(entree, nomAffiche) {
    const affiche = nomAffiche ? nomAffiche(entree) : '', vu = ECRITURES.get(entree); if (vu && vu.affiche === affiche) return vu.l;      // il change avec la langue
    const l = [], vus = new Map();      // chaque écriture → son recul ; la plus proche du vrai nom l'emporte
    const noter = (nom, r, autre) => {      // `autre` : la marque sous laquelle on l'appelle aussi (« Citroën|DS3 »)
      const m = ecrituresMarque(autre || entree.brand); if (m.noms[0] === 'renault' && /^\d/.test(nom)) noter('R' + nom, r + 0.02, autre);      // « r5 », « r5 turbo »
      const e = ecrire(nom), court = ecrire(String(nom).replace(PRECISION, ' ')), recul = court === e ? 0 : 0.02;
      for (const [t, plus] of [[normaliser(nom), 0], [e, 0], [souder(e), 0], [court, recul], [souder(court), recul]]) {
        const cle = `${autre}|${t}`; if (!t || vus.get(cle) <= r + plus) continue; vus.set(cle, r + plus);
        const mots = t.split(' ');
        l.push({ recul: r + plus, ordre: ORDRE.test(t) ? t : '', gamme: /^(?:mercedes|bmw)/.test(m.noms[0]) && (!NOMBRE.test(t) || ANCIENNE_MERCEDES.test(t)), nom: mots, mots: new Set([...m.mots, ...mots]), exacts: new Set([t, ...m.noms.map(x => `${x} ${t}`), ...(DOUBLE.test(nom) ? [] : [t.replace(/ /g, ''), ...m.noms.map(x => `${x}${t}`.replace(/ /g, ''))])]), brut: `${m.noms[0]} ${t}` });
      }
    };
    noter(entree.model, 0); if (affiche) noter(affiche, 0);
    for (const n of AUTRES_NOMS[entree.id] || []) { const i = n.indexOf('|'); noter(n.slice(i + 1), 0.02, i < 0 ? '' : n.slice(0, i)); }
    ECRITURES.set(entree, { affiche, l }); return l;
  }
  function trouver(saisie, catalogue, nomAffiche) {
    if (!String(saisie || '').trim()) return null;
    const rangs = new Map(), tel = normaliser(saisie), lus = [...new Set([normaliser(decimales(saisie)), ecrire(saisie)])].filter(Boolean);
    if (!lus.length) {      // aucune lettre latine : une voiture « Non classé » nommée « Лада Нива » se cherche comme elle est écrite
      const brut = String(saisie).trim().toLowerCase(); for (const c of catalogue) if (`${c.brand} ${c.model}`.toLowerCase().includes(brut)) rangs.set(c.id, 4);
      return rangs;
    }
    for (const entree of catalogue) {
      let r = Infinity;
      for (const x of textesDe(entree, nomAffiche)) for (const q of lus) {
        const mots = q.split(' '), serre = q.replace(/ /g, ''), dits = x.nom.filter(m => mots.includes(m)).length;
        let n = Infinity;
        if (x.exacts.has(q) || x.exacts.has(serre)) n = 0;
        else if (x.ordre && dits === x.nom.length && !` ${q} `.includes(` ${x.ordre} `)) continue;      // « e 300 » ne sort pas la 300 E
        else if (mots.every(m => x.mots.has(m))) n = !dits ? 2 : dits === x.nom.length ? 0.01 : 1 + Math.min(0.9, (x.nom.length - dits) / 10);
        /* Le détail suit le nom (« S 500 » n'est pas une Fiat 500), sauf la gamme, qui le précède (« Classe G G63 » : la G63, puis la Classe G). */
        else if (dits === x.nom.length && mots.every((m, i) => x.mots.has(m) || (x.gamme && GAMME.test(m)) || (i && DETAIL(m) && (m.length > 1 || i > mots.findIndex(y => x.nom.includes(y)))))) n = 0.5 - Math.min(8, dits) * 0.05 - (mots.some(m => GAMME.test(m) && !x.mots.has(m)) ? 0.01 : 0);
        else if (mots.every(m => [...x.mots].some(y => y.startsWith(m))) || [...x.exacts].some(y => y.startsWith(serre))) n = 3;
        else if (tel.length > 2 && (tel.includes(' ') ? ` ${x.brut}`.includes(` ${tel}`) : x.brut.includes(tel))) n = 4;
        r = Math.min(r, n + x.recul); if (!r) break;
      }
      if (r < 1) r += Math.max(0, RARETES.indexOf(entree.r)) / 1000;
      if (r < Infinity) rangs.set(entree.id, r);
    }
    const q = lus[0]; if (rangs.size && (!q.includes(' ') || [...rangs.values()].some(r => r < 1))) return rangs;
    /* Lire la saisie comme une réponse de l'IA, marque comprise (« peugeot 206 cc », voir `lireMarque`). Si rien ne ressort, un code de motorisation désigne une BMW ou une Mercedes (« 320d », « a180 ») ; d'abord s'il s'écrit
       « S 500 » : lu comme un nom, il donnerait la Fiat 500. */
    const l = [{ brand: '', model: q }]; if (GENERATION_911.test(q.split(' ')[0])) l.push({ brand: 'porsche', model: q });
    const lire = (l) => rapprocher(l.map(x => ({ ...x, confidence: 1 })), { catalogue, limite: 6 }).candidats.filter(c => c.finalConfidence >= SEUILS.sur * (c.source.marque ? 1 : 0.85));      // 0,85 : la décote d'une marque non donnée (`evaluer`)
    const codes = CODES.map(([r, brand]) => { const devant = ecrituresMarque(brand).noms.filter(x => q.startsWith(x + ' ')).sort((a, b) => b.length - a.length)[0], nu = devant ? q.slice(devant.length + 1) : q; return r.test(nu) && { brand, model: nu }; }).filter(Boolean);      // « Mercedes-Benz C 200 » : la marque se retire avant de lire le code
    let pistes = []; for (const x of /^(?:classe? )?[a-z] \d/.test(codes.length ? codes[0].model : q) ? [codes, l] : [l, codes]) if (!pistes.length) pistes = lire(x);
    /* « S 500 », « E 220 » : un code de motorisation tapé en entier passe devant les débuts de mots (« 500 SLC », « Fairlane 500 Skyliner »). */
    const debut = codes.length && pistes.length && pistes[0].source.brand === 'mercedes' && ![...rangs.values()].some(r => r < 2) ? 2.5 : 5;
    pistes.forEach((c, i) => { if (!(rangs.get(c.id) < debut)) rangs.set(c.id, debut + i / 10); });
    return rangs;
  }

  /* --------------------------------------------------------------------
     EXPOSITION — une seule fuite globale, comme gm-specs.js
     --------------------------------------------------------------------
     Même patron que window.GMSpecs (CLAUDE.md §2.1) : tout est privé à la
     clôture, seul le contrat est publié. Les fonctions internes sont
     exposées parce que le banc en a besoin et qu'elles sont pures — pas
     parce que l'application doit s'en servir. */
  const API = {
    VERSION_MATCHER,
    rapprocher,
    trouver,
    scoreCatalogue,
    confianceFinale,
    normaliser,
    marqueNormalisee,
    SEUILS,
    ALIAS_MARQUE,
    AUTRES_NOMS,
    STATUTS: ['CONFIRME', 'AMBIGU', 'AUCUNE_CORRESPONDANCE_SURE']
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  global.GMMatcher = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
