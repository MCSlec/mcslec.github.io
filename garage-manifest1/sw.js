/* Garage Manifest — service worker
   Stratégie : app-shell en cache-first (l'app tourne hors-ligne), réseau en repli.
   L'app (HTML+CSS+JS) est auto-contenue dans index.html : mettre index.html en
   cache suffit à rendre toute l'app disponible hors-ligne. Les données (photos,
   collection) vivent dans IndexedDB côté page, pas ici.

   v20.187.0 — Leaflet hébergé dans le dépôt : plus aucun CDN.
   v20.199.0 — Installation depuis le serveur (cache HTTP contourné) ; la mise à
             jour attend l'accord du joueur (« Mettre à jour » fonctionne).
   v20.215.0 — Anglais : /en/ (redirection vers ./?lang=en) mis en cache, et repli hors
             ligne d'une navigation sur SA page avant la coquille.
   v20.216.0 — Campagne du 05/12 : glossaire technique anglais (tout le corpus), Langue imposée
             par /en/ enfin enregistrable, jetons des surimpressions sur photo.
   v20.217.0 — Anglais complet : prose des fiches traduite (gm-contenu-en.js, 3 579 textes),
             libellés de générations et de déclinaisons, noms anglais officiels des modèles.
             gm-contenu-en.js n'est PAS dans EXTRAS, exprès : seul un joueur anglophone le
             demande (gm-specs.js l'ajoute), et la règle FRAIS ci-dessous le range alors en cache
             pour le hors-ligne. Le précharger ferait télécharger 0,5 Mo à chaque francophone.
   v20.218.0 — Réglages › Unités : métrique (source), kW ou impérial, converties à l'affichage.
   v20.219.0 — gm-compte.js 2.11.0 : « le cloud a-t-il changé ? » par lecture conditionnelle
             (If-None-Match → 304), auprès d'un serveur qui l'annonce (étape 21).
   v20.220.0 — Page Trophées qui débordait, catalogue affiché plus vite, Réglages nettoyés.
   v20.221.0 — Bandeau « Espace partenaire » retiré tant qu'il n'y a pas de sponsor.
   v20.222.0 — Écran de bienvenue quand le garage est vide.
   v20.223.0 — AMELIORATIONS points 3 à 12 et 14 : capture directe, « Je l'ai croisée », lien d'équipage,
             volet « Avancé », contrastes des deux thèmes, zoom, déclinaisons en double.
   v20.224.0 — Réglages › Avancé : ouvert par un code.
   v20.225.0 — Appareil photo : zoom (pincement, boutons) et haute définition (640 × 480 avant).
   v20.226.0 — Réseau faible : écran d'attente à la première ouverture ; copie en cache servie après
             3 s de silence du réseau. Image d'aperçu du lien partagé.
   v20.227.0 — Nouveau logo (icônes, pastille d'en-tête, image d'aperçu). Rien d'autre ne change.
   v20.228.0 — Logo fourni par le propriétaire : G de métal, arc rouge. Rien d'autre ne change.
   v20.229.0 — Refonte, lot 1 : l'app s'ouvre sur un Accueil ; Carte dans la barre, Profil en haut à droite.
   v20.230.0 — Refonte, lots 2 à 6 : Accueil, Garage, capture directe, révélation, constructeurs, Carte, Défis, Profil, Réglages.
   v20.231.0 — Boutons à la taille de leur texte ; sept valeurs de fiches sourcées, Peugeot 402 corrigée.
   v20.232.0 — AMELIORATIONS points 16 à 34 : 142 voitures courantes, carnet des rencontres, photos gardées pour
             plus tard (gm-rouleau.js, désormais utilisé), bilan de l'année, trophées, « Je la cherche »,
             partage d'une photo vers l'app (POST ./partage, plus bas), politique de sécurité (CSP).
   v20.233.0 — Nouvelle adresse des deux serveurs (reconnaissance, comptes). Rien d'autre ne change.
   v20.234.0 — Réglages › Avancé : « Fréquentation », des totaux par jour lus sur le serveur de reconnaissance.
   v20.235.0 — Un écran redessiné garde la place du joueur (listes, carte, Réglages hors ligne) ; carte quittée en
             plein zoom ; fenêtres et mesures lisibles par un lecteur d'écran. Aucune donnée ne change.
   v20.236.0 — Reconnaissance et recherche (gm-matcher.js 1.1.0) : les noms de la rue mènent à leur fiche, une voiture absente ne
             devient plus sa version rare ; « megane », « mx5 », « vw » trouvent enfin. 29 voitures de plus.
   v20.237.0 — 35 voitures de plus (Saxo, V70, Grand Cherokee, Tourneo Connect, Model S…). Reconnaissance : « A6 Avant e-tron »
             n'est plus prise pour une A6 (gm-matcher.js 1.1.1).
   v20.238.0 — Garage : le tri se voit d'emblée (« Trier », au-dessus de la liste), premières prises et puissance en plus, le critère
             écrit sous chaque voiture. « Non classé » : proposées sur l'Accueil et le Garage seulement, et mieux reconnues.
             « Porsche GT3 R » n'est plus prise pour la GT3 de route (gm-matcher.js 1.1.2).
   v20.239.0 — Six voitures de plus : Ford Falcon, Cadillac De Ville, Austin-Healey 100, Aston Martin Rapide, Citroën Acadiane,
             Rondeau M382.
   v20.240.0 — 168 anciennes de plus : Peugeot 403 et 505, Renault 12, Triumph TR, MGA, Alfa Giulia, Mercedes /8, BMW 2002, Jeep Willys,
             Volvo 740… 1 460 en tout. Une version de course (« C4 WRC ») n'est plus prise pour la voiture de route (gm-matcher.js 1.2.0).
   v20.241.0 — 159 voitures de rue de plus, d'aujourd'hui et des années 1990 : Ioniq, Smart #1, Polestar 4, MG5, Optima, Starlet, Terrano,
             CR-Z, Lancer, Lancia Thema… 1 619 en tout. Un nom porté par deux voitures (« Tipo », « 600 ») montre les deux.
   v20.242.0 — 304 voitures de plus : la fin de la rue (Audi Coupé et S2, Subaru Impreza, Honda Legend, Lexus LS, Daewoo, SsangYong, NIO,
             Zeekr…), le circuit (Oreca 07, 488 GT3, C4 WRC, 306 Maxi, Porsche 908, Sauber C9…), des supercars (McLaren 650S, 296 Speciale,
             849 Testarossa, Valhalla, Reventón…) et des classiques. 1 923 en tout. « 458 Spider », « 296 GTS », « Continental GTC » ou
             « DBX707 » sont reconnues d'office, et « 849 Testarossa », « Countach LPI 800-4 » ou « R34 GT-R » ne deviennent plus une autre
             voiture (gm-matcher.js 1.4.0). Les électriques n'affichent plus « moteur électrique électrique ».
   v20.243.0 — 154 voitures de plus, surtout des anciennes : Classe S W116 et W126, BMW 2800, 2000 CS et 328, Audi Super 90, Ford Taunus 17M,
             Facel Vega, Bugatti Type 51, Saab 900, Datsun 280ZX, Buick Grand National, Dodge Ram… 2 077 en tout. Elles se trouvent par leur
             nom de version (« 280 SE », « 122 S », « 2107 »), et « Classe A 180 » ou « Golf 1300 » ne deviennent pas pour autant une ancienne
             qui ne s'appelle que par un nombre (gm-matcher.js 1.5.0). Quand l'app hésite, les années aident à choisir. Le filtre « Pick-up »
             montre aussi F-150, Hilux, Silverado et Ram.
   v20.244.0 — La photo d'une marque se choisit : bouton « Couverture » sur sa page, dès que le joueur en a deux photos. Le choix vaut pour la
             page, la liste des constructeurs et l'Accueil ; il est gardé avec la collection (sauvegarde et compte compris).
             Bouton retour : deux écrans fermés à deux secondes d'écart faisaient parfois reculer d'un écran de trop.
             Le numéro DOIT être incrémenté à chaque modification d'un fichier
             mis en cache, sinon l'ancienne copie est resservie indéfiniment.
*/

const VERSION = "garage-v20.244.0";

/* ESSENTIEL : sans ces fichiers, l'app ne démarre pas hors-ligne.
   Mis en cache de façon atomique — si l'un manque, l'installation doit échouer
   bruyamment plutôt que produire une app à moitié hors-ligne. */
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
];

/* OPTIONNEL : confort (icônes) et modules complémentaires.
   Mis en cache un par un, et une absence n'empêche pas l'installation.
   C'est ce qui te permet d'ajouter ici un module AVANT de l'avoir déployé,
   sans casser le service worker entre-temps. */
const EXTRAS = [
  "./gm-specs.js",
  "./gm-matcher.js",
  "./gm-compte.js",
  "./gm-rouleau.js",
  /* /en/ : la page qui ouvre l'app en anglais (en/index.html). Sans elle en cache, un lien
     /en/ ouvert hors ligne retombait sur la coquille servie à l'adresse /en/ — ses chemins
     relatifs (gm-specs.js, vendor/…) visaient alors /en/… et rien ne se chargeait. */
  "./en/",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/protomaps-leaflet/protomaps-leaflet.js",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",
  "./vendor/barlow-condensed/barlow-condensed-latin-600-normal.woff2",
  "./vendor/barlow-condensed/barlow-condensed-latin-700-normal.woff2",
  "./vendor/barlow-condensed/barlow-condensed-latin-ext-600-normal.woff2",
  "./vendor/barlow-condensed/barlow-condensed-latin-ext-700-normal.woff2",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon-180.png",
  "./favicon-32.png",
];

/* Chemins jamais mis en cache : bancs d'essai et fichiers de travail, qu'on
   veut toujours frais sans avoir à incrémenter VERSION à chaque retouche. */
const HORS_CACHE = [/\/banc[-.]/i, /\/test[-.]/i, /\/apercu[-.]/i];

/* Fichiers servis en RÉSEAU D'ABORD : on veut toujours la dernière version,
   avec le cache comme filet hors-ligne. Y mettre tout module susceptible
   d'évoluer souvent. */
const FRAIS = [/gm-[a-z0-9-]+\.js$/i, /\/sw\.js$/i];

const estHorsCache = (url) => HORS_CACHE.some((re) => re.test(url.pathname));
const estFrais     = (url) => FRAIS.some((re) => re.test(url.pathname));

/* `cache: "reload"` : on va chercher les fichiers sur le SERVEUR, pas dans le cache
   HTTP du navigateur. GitHub Pages autorise dix minutes de cache (max-age=600) :
   une nouvelle version installée dans ce délai rangeait la copie PÉRIMÉE
   d'index.html, et c'est elle qui démarrait hors ligne, jusqu'à la version
   suivante (banc-sw.js). */
const fraisDuServeur = (url) => new Request(url, { cache: "reload" });

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then(async (cache) => {
      // Le shell d'abord : toute erreur ici doit faire échouer l'installation.
      await cache.addAll(SHELL.map(fraisDuServeur));
      // Les extras ensuite, individuellement et sans conséquence en cas d'échec.
      await Promise.all(
        EXTRAS.map((url) => cache.add(fraisDuServeur(url)).catch(() => {
          console.warn("[SW] extra non mis en cache :", url);
        }))
      );
      /* PAS de skipWaiting() ici. Il activait la nouvelle version d'office, en
         pleine utilisation : l'invitation « Nouvelle version disponible » de
         l'app s'affichait quand même, mais son bouton « Mettre à jour » ne
         faisait plus rien (la version était déjà active, la page ne se
         rechargeait pas) — et l'app ouverte continuait sur l'ancienne page
         avec le nouveau cache. La nouvelle version attend désormais l'accord
         du joueur (message SKIP_WAITING ci-dessous) ou la fermeture de l'app.
         Première installation : aucune version active, elle s'active seule. */
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== PARTAGE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* « Réseau d'abord », mais pas à n'importe quel prix (22/12). Dans la rue, le réseau peut être présent
   et ne rien répondre : l'app installée attendait alors l'abandon du navigateur (plus d'une minute)
   devant un écran vide, avec sa copie complète en cache. Au bout de PATIENCE_MS sans réponse, la
   copie part ; sans copie, on continue d'attendre. Un réseau qui vient de se taire n'a droit
   ensuite qu'à un court délai : sinon chaque fichier ajouterait ses trois secondes.
   Une réponse d'ERREUR (404, 5xx : site en travaux, hébergeur en panne) ne remplace pas une copie qui
   marche (24/12) : sans cela, l'app installée affichait la page d'erreur de l'hébergeur. `lireExact` ne
   rend que la page demandée : une adresse qui n'existe vraiment pas garde sa vraie réponse 404. */
const PATIENCE_MS = 3000, PATIENCE_COURTE_MS = 400, MEMOIRE_SILENCE_MS = 20000;
let silence = 0;
function reseauPuisCache(reseau, lireCache, lireExact = lireCache) {
  return new Promise((rendre) => {
    let rendu = false;
    const une = (r) => { if (!rendu && r) { rendu = true; rendre(r); } };
    const delai = Date.now() - silence < MEMOIRE_SILENCE_MS ? PATIENCE_COURTE_MS : PATIENCE_MS;
    const minuteur = setTimeout(() => { silence = Date.now(); lireCache().then(une, () => {}); }, delai);
    reseau.then((r) => { clearTimeout(minuteur); if (!rendu) silence = 0; if (r.status >= 400) lireExact().then((c) => une(c || r), () => une(r)); else une(r); },
      () => { clearTimeout(minuteur); lireCache().then((r) => une(r || Response.error()), () => une(Response.error())); });
  });
}

/* Photos partagées vers l'app (manifeste, `share_target`, Android) : le téléphone les envoie en POST à
   ./partage, une adresse qui n'existe pas sur le serveur. Elles restent ICI : rangées dans un cache à
   part, lues puis effacées par l'app (lireAction d'index.html). 30 images au plus, 40 Mo chacune. */
const PARTAGE = "gm-partage";
async function recevoirPartage(req) {
  try {
    const photos = (await req.formData()).getAll("photos").filter((f) => f && typeof f === "object" && /^image\//.test(f.type) && f.size < 40e6).slice(0, 30);
    await caches.delete(PARTAGE);
    const c = await caches.open(PARTAGE);
    for (const [i, f] of photos.entries())
      await c.put(new Request(`./partage/${String(i).padStart(2, "0")}`), new Response(f, { headers: { "Content-Type": f.type, "x-nom": encodeURIComponent(f.name || "photo.jpg").slice(0, 300), "x-date": String(f.lastModified || "") } }));
  } catch { /* l'app s'ouvre quand même, et dit qu'elle n'a rien pu lire */ }
  return Response.redirect("./?partage=1", 303);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method === "POST" && new URL(req.url).origin === self.location.origin && /\/partage$/.test(new URL(req.url).pathname)) { event.respondWith(recevoirPartage(req)); return; }
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch { return; }

  /* Pages web des stores (pages/ : confidentialité, support, suppression de compte) :
     le service worker ne s'en mêle pas. Hors ligne, le repli ci-dessous leur aurait
     substitué l'app — une politique de confidentialité remplacée par l'app trompe le
     lecteur, et l'app y démarrait à une mauvaise adresse (21/11, banc-sw.js). */
  if (url.origin === self.location.origin && /\/pages\//.test(url.pathname)) return;

  /* Navigations (ouverture de l'app) → réseau d'abord. Hors ligne : la page demandée si elle
     est en cache (/en/ et sa redirection vers ./?lang=en), sinon la coquille. */
  if (req.mode === "navigate") {
    event.respondWith(reseauPuisCache(fetch(req), () => caches.match(req, { ignoreSearch: true })
      .then((r) => r || caches.match("./index.html", { ignoreSearch: true })), () => caches.match(req, { ignoreSearch: true })));
    return;
  }

  // Fichiers de travail : toujours le réseau, jamais le cache.
  if (url.origin === self.location.origin && estHorsCache(url)) return;

  /* Modules complémentaires → réseau d'abord, cache en repli.
     On rafraîchit le cache au passage, pour que le hors-ligne dispose
     toujours de la dernière version connue. */
  if (url.origin === self.location.origin && estFrais(url)) {
    event.respondWith(reseauPuisCache(
      fetch(req).then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copie = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copie)).catch(() => {});
        }
        return res;
      }), () => caches.match(req, { ignoreSearch: true })));
    return;
  }

  // Même origine → cache d'abord, réseau ensuite (et on met en cache au passage).
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          // On ne met en cache QUE les réponses valides. Sans ce garde-fou, une
          // 404 passagère est mémorisée et resservie jusqu'au prochain VERSION.
          if (res && res.ok && res.type === "basic") {
            const copie = res.clone();
            caches.open(VERSION).then((cache) => cache.put(req, copie)).catch(() => {});
          }
          return res;
        /* Ici `cached` est forcément vide (sinon on l'aurait servi) : le renvoyer
           passait `undefined` à respondWith, qui lève une TypeError au lieu d'un
           simple échec réseau. Response.error() donne l'échec propre attendu. */
        }).catch(() => Response.error());
      })
    );
  }
});

// Permet à la page de forcer l'activation d'une nouvelle version.
self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting" || event.data?.type === "SKIP_WAITING") self.skipWaiting();

  /* Purge du cache des modules, à la demande. Sert de porte de sortie si un
     module reste bloqué en version ancienne : on efface sa copie sans toucher
     au shell, donc sans jamais casser le démarrage hors-ligne. */
  if (event.data?.type === "PURGE_MODULES") {
    event.waitUntil(caches.open(VERSION).then(async (c) => {
      for (const r of await c.keys()) {
        try { if (estFrais(new URL(r.url))) await c.delete(r); } catch (_) {}
      }
    }));
  }
});
