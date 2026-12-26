# chrono-boxe

- Dépôt privé de vitrine. Utilise `wt chrono-boxe <branche>`, lis le guide d’ai-dev puis travaille dans le worktree.
- Prépare uniquement le contenu statique de `public/` destiné au visiteur. Utilise des chemins relatifs. Aucune donnée privée, clé, pièce jointe ou note de travail.
- Exécute `make check`, teste le parcours mobile, commite et lance `ship`. Donne la PR, les preuves et les limites.
- Passe par une PR. Pousse sur main seulement si l’utilisateur te le demande : cela ne publie rien. Ne modifie pas les workflows. N’installe aucun secret.
- La fusion déclenche une CI. La publication du résultat est une décision humaine dans le dépôt socle.
- Une application avec serveur, base ou secrets nécessite un contrat d’exploitation approuvé séparément.
