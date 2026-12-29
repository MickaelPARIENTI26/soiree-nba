# Soirée NBA

Les statistiques NBA de la soirée, joueur par joueur : moyennes, seuils, 10 derniers matchs et confrontations. **0 € par mois.**

**Site en ligne : <https://mickaelparienti26.github.io/soiree-nba/>**

Il fonctionne sur téléphone et ordinateur. GitHub récupère les nouvelles données et republie le site environ toutes les 20 à 25 minutes, sans garantie : il peut prendre du retard. Le bouton **Actualiser** recharge la dernière version publiée. Les horaires sont ceux de Jérusalem.

La même application peut aussi tourner sur ton ordinateur, sans hébergement ni compte. C'est l'objet de la suite.

## Démarrer sur ton ordinateur

1. Installe [Node.js](https://nodejs.org) (version LTS, gratuite) si ce n'est pas déjà fait. Il faut la version 20 ou plus.
2. Double-clique sur `Demarrer.cmd` sous Windows, ou sur `Demarrer.command` sur Mac.

Le navigateur s'ouvre sur <http://localhost:4280>. Laisse la fenêtre noire ouverte tant que tu utilises le site.

Le premier lancement télécharge la saison, environ 30 Mo. Ensuite, le site fonctionne même sans Internet avec les dernières données reçues.

## Mettre à jour les données

Au démarrage, puis quand tu reviens sur la page, le site vérifie les sources si la dernière vérification date de plus d'une heure. Le bouton **Actualiser** le fait à la demande.

| Donnée | Fichier SportsDataverse |
|---|---|
| Statistiques par joueur et par match | `nba_stats_player_game_logs` |
| Calendrier | `nba_stats_schedules` |
| Effectifs | `nba_stats_rosters` |
| Horaires et reports | `espn_nba_schedules` |
| Disponibilités, en secours | `nba_stats_injury_report` |

Les fichiers viennent de [SportsDataverse](https://github.com/sportsdataverse/sportsdataverse-data), licence CC BY 4.0. Ils sont mis à jour par des bénévoles, sans garantie d'horaire.

Les absents viennent directement du **rapport officiel de la NBA**, un PDF republié tous les quarts d'heure. Si sa lecture échoue, le fichier de SportsDataverse prend le relais. Ce site est personnel, non commercial et sans lien avec la NBA.

## Ce qu'il faut savoir

- **Filtre de la liste.** Avec un seuil, la liste garde les joueurs qui l'ont dépassé au moins 5 fois sur leurs 10 derniers matchs, les plus réguliers d'abord. Le nombre se règle de 1 à 10, ou « Tous les joueurs ». La moyenne ne filtre pas. En tout début de saison ou de playoffs, baisse ce nombre : personne n'a encore joué assez de matchs.
- **Pas de direct.** Les statistiques d'une soirée arrivent après publication, en général le lendemain. La date couverte est affichée en haut.
- **Disponibilités.** L'heure du rapport est affichée au-dessus de la liste, avec un lien vers le document de la NBA. Les équipes complètent leur liste au fil de la journée : regarde-la de nouveau juste avant le match, un forfait peut encore tomber. Un joueur sans mention n'est pas cité dans le rapport : son statut reste « inconnu ».
- **Effectifs passés.** Le site enregistre les effectifs à chaque changement. Avant ton premier lancement, il les reconstitue d'après les matchs joués et le signale.
- **Finale de NBA Cup et play-in.** La source ne publie pas toujours ces statistiques. La fiche indique alors un bilan incomplet.

## Dépannage

| Problème | Solution |
|---|---|
| « Mise à jour incomplète » | Les dernières données valides restent affichées. Réessaie plus tard avec **Actualiser**. |
| « Bilan incomplet » | Un match ou une valeur manque pour ce joueur. La fiche donne la date. Le bilan se complète à la mise à jour suivante. |
| « Le port 4280 est pris » | Lance avec un autre port. Windows : `set PORT=4300` puis `node server\main.js --open`. Mac : `PORT=4300 node server/main.js --open`. |
| Le site en ligne n'avance plus | Sur GitHub, onglet **Actions** : ouvre « Mise à jour du site » puis **Run workflow**. GitHub suspend les mises à jour d'un dépôt sans activité depuis 60 jours ; le même onglet permet de les réactiver. |
| Données étranges | Ferme le site, renomme le dossier `data`, puis relance : tout est téléchargé à nouveau. Les effectifs datés déjà enregistrés sont dans ce dossier. |

## Accès privé à la version locale (option désactivée)

Pour consulter le site depuis un téléphone, l'adresse en ligne suffit. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) donne un accès privé, sans publication sur Internet. L'ordinateur et le site doivent rester allumés.

1. Installe Tailscale sur l'ordinateur et sur l'iPhone, avec le même compte.
2. Démarre le site en indiquant ton identifiant Tailscale, le seul qui sera accepté. Windows : `set NBA_TAILSCALE_LOGIN=ton-identifiant` puis `node server\main.js --open`. Mac : `NBA_TAILSCALE_LOGIN=ton-identifiant node server/main.js --open`.
3. Lance `tailscale serve --bg 4280`, puis ouvre sur l'iPhone l'adresse en `.ts.net` affichée.

N'utilise pas `tailscale funnel`, qui rendrait le site public. Pour arrêter : `tailscale serve reset`.

## Pour le modifier

Aucune bibliothèque à installer. Les tests se lancent avec `npm test`.

- `public/lib/` : règles de calcul, dates et vues, sans affichage.
- `public/ui/` et `public/app.js` : affichage.
- `server/` : téléchargement, contrôle des fichiers et serveur local.
- `data/` : données locales, hors de Git.
- `npm run build` : construit la version en ligne dans `dist/`.
- `.github/workflows/site.yml` : mise à jour automatique du site en ligne. Chaque mise à jour lance la suivante après 20 minutes, délai réglé dans l'environnement `attente` du dépôt. Pour tout arrêter : onglet **Actions**, « Mise à jour du site », puis **Disable workflow**. Les données reçues sont gardées dans la branche `donnees`.
