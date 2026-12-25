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

  const VERSION_MATCHER = '1.1.1';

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
    'volkswagen utilitaires': 'volkswagen'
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
    'renault-4': ['4', '4L', 'R4L'], 'renault-5': ['Super 5'], 'renault-clio-rs-line': ['Clio 5 RS Line', 'Clio V RS Line'],
    'renault-20-30': ['20', '30'], 'renault-4-etech': ['4 E-Tech'], 'renault-super5-gt': ['Super 5 GT Turbo', '5 GT Turbo'],
    'peugeot-traveller': ['Expert', 'Traveller', 'Expert Tepee', 'e-Expert', 'e-Traveller'], 'peugeot-partner': ['Partner Tepee', 'e-Partner'], 'peugeot-206': ['206+'],
    'citroen-2cv': ['2CV6', '2CV4', '2CV Charleston'], 'citroen-ds-classic': ['DS', 'DS 19', 'DS 20', 'DS 21', 'DS 23', 'DS Pallas'], 'citroen-gs': ['GS', 'GSA'], 'citroen-zx-16v': ['ZX 16V', 'ZX Volcane'],
    'citroen-c4-picasso': ['C4 Picasso', 'Grand C4 Picasso', 'C4 SpaceTourer', 'Grand C4 SpaceTourer'], 'citroen-jumpy': ['Dispatch', 'SpaceTourer', 'ë-Jumpy', 'ë-SpaceTourer'], 'citroen-jumper': ['Relay'],
    'ds-3': ['Citroën|DS3', 'DS 3 Crossback'], 'ds-4-moderne': ['Citroën|DS4', 'N°4'], 'ds-5': ['Citroën|DS5'], 'ds-7': ['DS 7 Crossback'],
    'vw-transporter': ['Transporter T5', 'Transporter T6', 'T5', 'T6', 'T6.1', 'T7', 'Multivan', 'Caravelle', 'California'], 'vw-t4': ['T4', 'Combi T4'], 'vw-t3': ['T3', 'Combi T3'],
    'vw-combi': ['Combi', 'T1', 'T2', 'Combi T1', 'Combi T2', 'Type 2'], 'vw-coccinelle': ['Beetle', 'Käfer', 'Type 1'], 'vw-new-beetle': ['Beetle'], 'vw-up': ['e-up!'], 'vw-id4': ['ID.4', 'ID.5'], 'vw-cc': ['Passat CC', 'CC'], 'vw-crafter': ['Grand California'],
    'vw-golf-g60': ['Golf G60', 'Golf Rallye'], 'vw-golf-mk1': ['Golf 1', 'Golf I'], 'vw-golf-gti-mk1': ['Golf 1 GTI', 'Golf I GTI', 'Golf GTI 1'],
    'audi-quattro': ['Ur-Quattro'], 'audi-rs3': ['RS3 Sportback', 'RS3 Berline'], 'audi-rs6': ['RS6'], 'audi-rs4': ['RS4'], 'audi-rs2': ['RS2'], 'audi-rs7': ['RS7'], 'audi-s7': ['S7'], 'audi-s1': ['S1'], 'audi-rsq3': ['RSQ3'], 'audi-rsq8': ['RSQ8'],
    'bmw-330i': ['330i', '330e'], 'bmw-335i': ['335i'], 'bmw-m550i': ['M550i', '540i'], 'bmw-x3m': ['X3 M', 'X4 M'], 'bmw-x5m-comp': ['X6 M'], 'bmw-m135i': ['M135i', 'M140i'], 'bmw-m235i': ['M235i', 'M240i'],
    'mercedes-ml': ['ML'], 'mercedes-classe-v': ['Marco Polo'], 'mercedes-190': ['190', '190E', '190D'], 'mercedes-w124': ['W124', 'Classe E W124'], 'mercedes-a45': ['A45', 'A45 AMG'], 'mercedes-c63': ['C63 S', 'C63 AMG'],
    'mercedes-e63': ['E63 S', 'E63 AMG'], 'mercedes-g63': ['G63 AMG'], 'mercedes-glc43': ['GLC 43', 'GLC 63', 'GLC 63 S'], 'mercedes-gle63': ['GLE 53', 'GLE 63', 'GLE 63 S'], 'mercedes-amg-gt': ['AMG GT', 'AMG GT S', 'GT 63', 'GT 63 S', 'AMG GT 63', 'AMG GT 63 S'], 'mercedes-gt63': ['GT 63', 'GT 63 S', 'AMG GT 63', 'AMG GT 63 S', 'AMG GT 4 portes', 'GT 63 S 4 portes'],
    'opel-combo': ['Combo Life', 'Combo Cargo'], 'opel-vivaro': ['Zafira Life'], 'renault-scenic': ['Mégane Scénic'], 'ford-c-max': ['Focus C-Max'], 'volvo-xc40': ['EX40'],
    'ford-transit-custom': ['Transit Custom', 'Tourneo Custom'], 'ford-transit-connect': ['Transit Connect', 'Tourneo Connect', 'Grand Tourneo Connect'], 'ford-mustang-boss': ['Mustang Boss 302', 'Mustang Boss 429'], 'ford-mustang-shelby': ['Mustang GT350', 'Mustang GT500', 'Ford|Mustang Shelby GT350', 'Ford|Mustang Shelby GT500'],
    'ford-fiesta-xr2i': ['Fiesta XR2i', 'Fiesta RS Turbo'],
    'fiat-fiorino': ['Fiorino', 'Qubo', 'Fiorino Qubo'], 'fiat-scudo': ['E-Scudo'], 'fiat-ulysse': ['E-Ulysse'], 'opel-movano': ['Movano-e'],
    'nissan-primastar': ['NV300'], 'nissan-nv200': ['e-NV200', 'Evalia', 'NV200 Evalia'], 'mitsubishi-l200': ['Triton', 'Strada'], 'volvo-xc70': ['V70 XC', 'V70 Cross Country'], 'citroen-saxo-vts': ['Saxo VTR'], 'suzuki-alto-works': ['Alto Works'],
    'fiat-500': ['500C', '500e', '500 Hybrid'], 'fiat-500-classic': ['Nuova 500', '500 (1957)', '500 Classic'], 'fiat-punto-gt': ['Punto GT', 'Punto HGT', 'Punto Abarth'],
    'abarth-595': ['595 Competizione', '695', '500', 'Fiat|500 Abarth', 'Fiat|Abarth 500', 'Fiat|Abarth 595'],
    'toyota-gr86': ['GT86'], 'toyota-supra-mk4': ['Supra MK4', 'Supra Mk IV'], 'toyota-supra-mk3': ['Supra MK3', 'Supra Mk III'], 'mitsubishi-evo': ['Lancer Evo', 'Evo'], 'toyota-proace': ['Proace Verso'], 'toyota-proace-city': ['Proace City Verso'], 'toyota-aygo': ['Aygo X-Play', 'Aygo X-Cite', 'Aygo X-Clusiv'],
    'kia-ceed': ['ProCeed', "Pro Cee'd"],
    'seat-leon-cupra': ['SEAT|León Cupra', 'SEAT|León Cupra R'], 'seat-ibiza-cupra': ['Ibiza Cupra', 'SEAT|Ibiza Cupra', 'SEAT|Ibiza Bocanegra'],
    'mazda-2': ['2'], 'mazda-3': ['3'], 'mazda-6': ['6'], 'mg-3': ['3'], 'mg-4': ['4', 'MG4 Electric'], 'mg-hs': ['EHS'],
    'mini-cooper': ['Hatch', 'One', 'Cabrio', 'Cooper D', 'Cooper SE'], 'mini-countryman': ['Cooper Countryman', 'Cooper S Countryman', 'Cooper SE Countryman'], 'mini-clubman': ['Cooper Clubman', 'Cooper S Clubman'], 'mini-paceman': ['Cooper Paceman', 'Cooper S Paceman', 'John Cooper Works Paceman', 'JCW Paceman'], 'mini-jcw': ['JCW'], 'mini-jcw-gp': ['John Cooper Works GP'], 'mini-countryman-jcw': ['Countryman JCW'], 'mini-classic': ['Mini', 'Austin|Mini', 'Rover|Mini', 'Austin Mini', 'Mini 1000'],
    'landrover-evoque': ['Range Rover Evoque'], 'landrover-rr-sport': ['Sport'], 'landrover-velar': ['Velar'], 'landrover-defender': ['Defender 90', 'Defender 110', 'Defender 130'], 'landrover-defender-classic': ['Defender 90', 'Defender 110', 'Series I', 'Series II', 'Series III', 'Series 1', 'Series 2', 'Series 3'],
    'porsche-911': ['911', '911 Carrera 4', '992', '991', '997', '996'], 'porsche-911-carrera-s': ['911 Carrera 4S'], 'porsche-911-gts': ['911 Carrera 4 GTS', '911 GTS'], 'porsche-911-turbo': ['911 Turbo S', '930', '930 Turbo'],
    'porsche-956-962': ['956', '962'], 'porsche-macan-gts': ['Macan GTS', 'Macan Turbo'], 'porsche-taycan-turbo': ['Taycan Turbo', 'Taycan Turbo S'], 'porsche-cayenne-turbo': ['Cayenne Turbo', 'Cayenne Turbo S', 'Cayenne Turbo GT'],
    'porsche-cayman-gt4': ['718 Cayman GT4', 'Cayman GT4', '718 Cayman GT4 RS'], 'porsche-boxster': ['718 Boxster'], 'porsche-boxster-s': ['718 Boxster S'], 'porsche-boxster-spyder': ['718 Spyder'], 'porsche-cayman': ['718 Cayman'], 'porsche-cayman-s': ['718 Cayman S'],
    'alpine-a110-og': ['A110 1600S', 'A110 1300'], 'alpine-gta': ['GTA', 'A610', 'V6 GT'], 'alpine-a110': ['A110 GT'], 'alpine-a110-s': ['A110 S'],
    'jaguar-xk': ['XK', 'XKR'], 'jaguar-ftype-r': ['F-Type R', 'F-Type SVR'],
    'ferrari-ff': ['FF', 'GTC4Lusso'], 'ferrari-400': ['400', '412'], 'ferrari-monza-sp': ['Monza SP1', 'Monza SP2'], 'mclaren-720s': ['720S', '750S'], 'ultima-gtr': ['GTR'], 'amc-javelin': ['Javelin', 'AMX'], 'cord-810': ['810', '812'],
    'chevrolet-aveo': ['Kalos'], 'daewoo-matiz': ['Chevrolet|Matiz'], 'smart-roadster': ['Roadster Coupé', 'Roadster Brabus'], 'honda-civic-si': ['Civic Si'], 'lancia-delta': ['Delta HF Integrale', 'Delta Integrale Evoluzione'],
    // rebaptisée, ou vendue sous un autre nom : ce que disent nos propres fiches
    'mercedes-slk': ['SLC'], 'opel-speedster': ['VX220'], 'vw-181': ['Thing', 'Trekker'], 'autozam-az1': ['Suzuki|Cara'], 'plymouth-prowler': ['Chrysler|Prowler'],
    // le surnom suffit (celui de la Topolino, non : Fiat en vend une nouvelle depuis 2023)
    'ferrari-daytona-365': ['Daytona'], 'ruf-ctr': ['Yellowbird'], 'nissan-hakosuka': ['Hakosuka'], 'uaz-452': ['Bukhanka'], 'porsche-935': ['Moby Dick'], 'lada-2101': ['Jigouli'],
    // nom long de la fiche, nom court de la rue
    'porsche-911-gt3': ['GT3'], 'porsche-911-gt3rs': ['GT3 RS'], 'porsche-911-gt2rs': ['GT2 RS'], 'porsche-911-carrera-rs-27': ['Carrera RS 2.7', '911 RS 2.7', '911 2.7 RS'], 'porsche-cayman-gts': ['718 Cayman GTS', 'Cayman GTS', 'Cayman GTS 4.0'],
    'ferrari-308': ['308', '308 GTB', '308 GTS'], 'ferrari-dino': ['Dino', 'Dino 246', 'Dino 246 GTS'], 'ferrari-360-challenge-stradale': ['Challenge Stradale'], 'ferrari-458-speciale-a': ['458 Speciale Aperta'], 'bentley-blower': ['Blower'],
    'mercedes-300sl': ['300 SL Papillon'], 'mercedes-pagode': ['Pagode', '230 SL', '250 SL'], 'mercedes-190e-cosworth': ['190E Cosworth'], 'peugeot-205-t16': ['205 T16', '205 Turbo 16'], 'subaru-22b': ['22B', 'Impreza 22B'], 'simca-1000': ['1000 Rallye'],
    'pontiac-firebird': ['Trans Am'], 'jeep-trackhawk': ['Trackhawk'], 'lambo-countach-qv': ['Countach QV'], 'vw-golf-16s': ['Golf 2 GTI 16S', 'Golf II GTI 16S', 'Golf GTI 16V'], 'toyota-gr-supra': ['Supra A90', 'Supra MK5', 'Supra Mk V'],
    'ford-escort-cosworth': ['Escort Cosworth'], 'ford-sierra-cosworth': ['Sierra Cosworth'],
    // la version électrique porte le nom de la voiture, un « e » devant
    'peugeot-208': ['e-208'], 'peugeot-2008': ['e-2008'], 'peugeot-308': ['e-308'], 'peugeot-3008': ['e-3008'], 'peugeot-5008': ['e-5008'], 'peugeot-408': ['e-408'], 'peugeot-rifter': ['e-Rifter'],
    'citroen-c3': ['ë-C3'], 'citroen-c3-aircross': ['ë-C3 Aircross'], 'citroen-c4': ['ë-C4'], 'citroen-c4-x': ['ë-C4 X'], 'citroen-berlingo': ['ë-Berlingo'], 'vw-golf': ['e-Golf'], 'kia-niro': ['e-Niro'], 'kia-soul': ['e-Soul'],
    // un seul modèle de ce nom : la rue laisse tomber « Spyder », « Hybrid » ou « AMG »
    'mercedes-sls': ['SLS'], 'citroen-traction': ['Traction'], 'porsche-918': ['918'], 'porsche-919': ['919'], 'porsche-550': ['550'], 'toyota-ts050': ['TS050'], 'toyota-gr010': ['GR010'], 'audi-r10-tdi': ['R10'], 'isuzu-117': ['117'],
    'bmw-1m': ['1M', '1 Series M Coupé'], 'alfa-duetto': ['Duetto'], 'renault-spider': ['Spider'], 'shelby-daytona-coupe': ['Daytona', 'Cobra Daytona'], 'ferrari-scuderia-spider-16m': ['16M', 'Scuderia 16M'], 'audi-s1-e2': ['S1 E2', 'Quattro S1 E2']
  };

  /* Faux amis : des voitures réelles, absentes du catalogue, dont le nom contient celui d'une fiche de la même marque. Jamais d'office,
     finition comprise (« Almera Tino 2.2 dCi ») : au plus une piste. Le jour où l'une d'elles entre au catalogue, sa fiche porte ce nom et
     la ligne ne sert plus. */
  const FAUX_AMIS = ['jeep|cherokee kl', 'ford|transit courier', 'ford|tourneo courier', 'mitsubishi|eclipse cross', 'mitsubishi|space wagon', 'mitsubishi|space runner', 'citroen|e mehari', 'toyota|verso s', 'toyota|yaris verso',
    'audi|q8 e tron', 'audi|a6 e tron', 'audi|s6 e tron', 'toyota|proace max', 'nissan|almera tino', 'honda|e ny1', 'suzuki|e vitara', 'opel|gt roadster', 'alfa romeo|giulia super', 'volkswagen|polo classic', 'land rover|range rover classic', 'chevrolet|captiva sport'];
  const PIEGES = FAUX_AMIS.map(x => x.split('|'));

  /* Mots qui ne désignent pas une AUTRE voiture : carrosserie, énergie, transmission, allure. Ils comptent peu (mais comptent :
     « 406 Coupé » reste distinct de « 406 »). Avant le 25/12, « Sportback » pesait autant que « A3 », et une A3 Sportback
     hésitait avec une S1 Sportback. */
  const POIDS_LEGER = 0.15;
  const MOTS_LEGERS = ['sportback avant allroad touring tourer tourisme sports break estate wagon sw variant cabriolet cabrio convertible decapotable roadster spyder spider coupe',
    'shooting brake berline sedan saloon limousine hatch hatchback portes places hybrid hybride phev electric electrique ev bev facelift phase generation gen pack edition competition amg',
    'stline sline rline rsline gtline gsline amgline nline frline msport grsport crosscountry',
    'v6 v8 v10 v12 quattro xdrive sdrive 4motion 4matic awd 4wd tdi tsi tfsi fsi dci hdi bluehdi puretech tce cdti cdi crdi tdci ecoboost multijet jtdm skyactiv'];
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
  const souder = (s) => s.replace(/\b([a-z]{1,2}) (\d{1,3}[a-z]{0,2})\b/g, '$1$2');
  function forme(texte, entreParentheses, reponse) {      // `reponse` : le nom vient de l'IA. Dans une FICHE, le chiffre fait partie du nom (« Model 3 », « 9-3 »)
    const mots = new Map(), details = (entreParentheses || '').split(' ').filter(m => m && !texte.split(' ').includes(m)); let poids = 0; const fort = [];
    for (const m of texte.split(' ')) if (m && !mots.has(m)) { const p = LEGERS.has(m) || (reponse && mots.size && RANG.test(m)) ? POIDS_LEGER : 1; mots.set(m, p); poids += p; if (p === 1) fort.push(m); }
    const cle = [...mots.keys()].sort().join(' '); for (const m of details) { mots.set(m, POIDS_LEGER); poids += POIDS_LEGER; }
    return { texte, serre: texte.replace(/ /g, ''), cle, plein: details.length ? [...mots.keys()].sort().join(' ') : '', fort: fort.join(' '), mots, poids, details };
  }
  const PRECISION = /\([^)]*\)|«[^»]*»/g;                   // « M3 (E30) », « 365 GTB/4 « Daytona » » : la génération ou le surnom, que la rue dit ou ne dit pas
  /* Un nom → une ou deux formes : telle quelle, et lettres soudées aux chiffres (« SL 500 » ne doit pas devenir seulement « sl500 »). */
  function formes(nom, reponse) {
    const n = String(nom == null ? '' : nom), hors = n.replace(PRECISION, ' '), dans = (n.match(PRECISION) || []).join(' ');
    const t = ecrire(hors), p = ecrire(dans); if (!t) return p ? [forme(p, '', reponse)] : [];
    const s = souder(t); return s === t ? [forme(t, p, reponse)] : [forme(t, p, reponse), forme(s, p, reponse)];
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
      if (GAMME.test(tete) && suite.some(x => !LEGERS.has(x) && !RANG.test(x))) lire(suite);      // la gamme, puis la voiture : « Série 5 M5 », « Classe G G63 »
      if (marque === 'porsche' && GENERATION_911.test(tete)) lire(['911', ...suite]);      // code de génération = une 911
      if (marque === 'bmw' && (m = /^m?([1-8])[1-6]\d[a-z]{0,3}$/.exec(tete))) lire(['serie' + m[1], ...suite], DECOTE_SERIE);
      if (marque === MERCEDES && (m = /^([abcegsv])\d{2,3}[a-z]{0,2}$/.exec(tete))) lire(['classe' + m[1], ...suite], DECOTE_SERIE);
    }
    /* Une voiture que nous n'avons pas, reconnue dans la réponse (voir `FAUX_AMIS`) : aucune autre fiche ne sort d'office. */
    const [, piege = ''] = PIEGES.find(([mq, nom]) => (!marque || mq === marque) && l.some(({ f }) => [f.texte, f.fort].some(t => ` ${t} `.includes(` ${nom} `)) || f.serre === nom.replace(/ /g, ''))) || [];      // `fort` : « A6 Avant e-tron » cache « A6 e-tron »
    return l.map(x => ({ ...x, piege }));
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
  function comparer(q, e, piege) {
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
    if (manque || (piege && !` ${e.texte} `.includes(` ${piege} `))) return { score: plafonner(base), dits };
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
      for (const { f, k: decote, piege } of lues) {
        if (autre && f.serre.length < 3) continue;      // « MG 5 » n'est pas une piste vers la Renault 5
        for (const e of nom.formes) { const r = comparer(f, e, piege), x = r.score * decote * k; if (x > mieux.score) mieux = { score: x, dits: decote < 1 ? { ...r.dits, deduit: true } : r.dits }; }
      }
    }
    return mieux;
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

    const candidats = [...parId.values()]
      .sort((a, b) => b.finalConfidence - a.finalConfidence)
      .slice(0, limite);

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
    const deux = (a, b) => { const p = memes(a, b); return !!p && p[0].lu === p[1].lu && p.every((x, i) => x.complet && !x.identique && !x.deduit && x.nom.some(m => !GAMME.test(m) && !p[1 - i].serre.includes(m))); };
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
    return { statut: 'CONFIRME', candidats, marge,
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
        l.push({ recul: r + plus, nom: mots, mots: new Set([...m.mots, ...mots]), exacts: new Set([t, t.replace(/ /g, ''), ...m.noms.flatMap(x => [`${x} ${t}`, `${x}${t}`.replace(/ /g, '')])]), brut: `${m.noms[0]} ${t}` });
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
        else if (mots.every(m => x.mots.has(m))) n = !dits ? 2 : dits === x.nom.length ? 0.01 : 1 + Math.min(0.9, (x.nom.length - dits) / 10);
        /* Le détail suit le nom (« S 500 » n'est pas une Fiat 500), sauf la gamme, qui le précède (« Classe G G63 » : la G63, puis la Classe G). */
        else if (dits === x.nom.length && mots.every((m, i) => x.mots.has(m) || GAMME.test(m) || (i && DETAIL(m)))) n = 0.5 - Math.min(8, dits) * 0.05 - (mots.some(m => GAMME.test(m) && !x.mots.has(m)) ? 0.01 : 0);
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
    const codes = CODES.filter(([r]) => r.test(q)).map(([, brand]) => ({ brand, model: q }));
    let pistes = []; for (const x of /^(?:classe? )?[a-z] \d/.test(q) ? [codes, l] : [l, codes]) if (!pistes.length) pistes = lire(x);
    pistes.forEach((c, i) => { if (!rangs.has(c.id)) rangs.set(c.id, 5 + i / 10); });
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
