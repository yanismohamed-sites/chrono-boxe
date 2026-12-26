# chrono-boxe

Chrono de boxe installable sur iPhone, utilisable hors ligne, sans compte ni serveur applicatif.

Les fichiers servis sont dans `public/`. Ils sont construits depuis `src/` et `static/`, puis commités : la CI ne construit rien. Ne pas modifier `public/` à la main.

```bash
npm ci
npm run build       # reconstruit public/
npm run typecheck
npm test            # moteur du chrono, stockage, sons
npm run e2e         # parcours dans Chromium (PART=390, 1440 ou offline pour une partie)
make check
```

## Choix à connaître

- Les sons se mélangent avec la musique du téléphone et se taisent en mode silencieux.
- La séance en cours n'est pas reprise si iOS ferme l'application.
- Favoris et historique restent sur l'appareil (`localStorage`).
- Mentions légales : `static/mentions-legales.html`, page sans JavaScript (éditeur non professionnel, aucune adresse de contact publiée).

## Composants

Les fichiers de `src/components/` viennent de [composents](https://github.com/yanisMX/composents), avec de petites adaptations notées en tête de fichier.
