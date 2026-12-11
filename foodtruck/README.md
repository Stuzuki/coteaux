# L'Imprévu — site du food truck

Site vitrine + commande en ligne + fidélité + privatisation, avec un espace admin.

## Modifier le site (espace admin)

1. Ouvrez le site et cliquez sur **Espace admin** tout en bas de la page (ou ajoutez `#/admin` à l'adresse).
2. Connectez-vous avec votre **clé GitHub** (la marche à suivre est expliquée sur la page de connexion :
   jeton « fine-grained » limité à ce dépôt, permission **Contents : Read and write**).
3. Modifiez ce que vous voulez : nom, logo, couleurs, textes de l'accueil, lieux et horaires,
   carte (noms, prix, photos, options, disponibilité), codes promo, offres, fidélité, privatisation,
   pied de page, mentions légales.
4. Cliquez sur **Publier** : les changements sont enregistrés dans le dépôt et visibles par tout le
   monde après 1 à 2 minutes.

Sans clé GitHub valide, personne ne peut rien modifier. **Se déconnecter** retire l'accès de l'appareil.

Tout le contenu est dans `data/site.json` ; les photos importées vont dans `uploads/`.

## À savoir

- Les commandes, points fidélité et demandes de privatisation restent dans le navigateur du client :
  pour les recevoir au truck, il faut brancher un service (caisse, e-mail, paiement en ligne…).
- Hors de GitHub Pages (ordinateur, aperçu), l'espace admin fonctionne en **mode démo**
  (mot de passe `admin`) et les modifications restent sur l'appareil.

## Lancer en local

```bash
python3 -m http.server 8000
```
puis ouvrez http://localhost:8000
