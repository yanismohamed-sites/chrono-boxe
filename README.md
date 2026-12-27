# chrono-boxe

Chrono de boxe installable sur iPhone, utilisable hors ligne, sans compte ni serveur applicatif.

Les fichiers servis sont dans `public/`. Ils sont construits depuis `src/` et `static/`, puis commités : la CI ne construit rien. Ne pas modifier `public/` à la main.

```bash
npm ci
npm run build       # reconstruit public/
npm run typecheck
npm test            # moteur du chrono, séries, stockage, sons
npm run e2e         # parcours dans Chromium (PART=390, 1440, offline ou favoris pour une partie)
make check
```

## Choix à connaître

- Les sons se mélangent avec la musique du téléphone et se taisent en mode silencieux.
- La séance en cours n'est pas reprise si iOS ferme l'application.
- Fractionné : une série enchaîne les répétitions (effort, repos, effort). La pause globale remplace le dernier repos entre deux séries. Sparring reste en rounds.
- « Favoris », en haut de l'accueil : la ligne entière choisit un chrono, le crayon le renomme ou le supprime.
- « Fractionné libre » jamais réglé (30 / 30 × 10) passe à 4 répétitions, pause 1:00, 3 séries. Réglé ou enregistré en favori, il garde ses valeurs.
- Favoris et historique restent sur l'appareil : `localStorage`, avec une copie dans `IndexedDB` reprise si la première manque (`src/persist.ts`). Chaque changement est écrit tout de suite.
- Sur iPhone, l'application installée et Safari ont chacun leur stockage, et Safari peut effacer les données d'un site non visité.
- Mentions légales : `static/mentions-legales.html`, page sans JavaScript (éditeur non professionnel, aucune adresse de contact publiée).

## Composants

Les fichiers de `src/components/` viennent de [composents](https://github.com/yanisMX/composents), avec de petites adaptations notées en tête de fichier.
