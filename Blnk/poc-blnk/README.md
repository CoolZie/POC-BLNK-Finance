# POC e-commerce Node.js avec Blnk Finance

Ce projet est une application CLI métier (pas un proxy d'API Blnk) qui simule une boutique e-commerce avec wallets et paiements gérés par Blnk.

## Objectif

Montrer un cas d'usage concret:

- création des acteurs (`platform`, `seller`, `customer`)
- création des wallets (`balances`)
- top-up client
- checkout client -> plateforme
- payout plateforme -> vendeur (commission plateforme conservée)
- refund commande (reverse payout + remboursement client)
- reporting des soldes et commandes

## Architecture du flux financier

Acteurs et wallets:

- `platform_wallet`
- `seller_wallet`
- `customer_wallet`

Flux checkout:

1. Le client paie la commande: `customer -> platform`
2. La plateforme paie le vendeur: `platform -> seller`
3. La différence reste la commission plateforme.

Flux refund:

1. Reverse payout vendeur: `seller -> platform`
2. Remboursement client: `platform -> customer`

## Prérequis

- Blnk actif sur `http://localhost:5001`
- Node.js `>= 18`

## Installation / Configuration

Depuis le dossier `poc-blnk`:

```bash
cp .env.example .env
export $(grep -v '^#' .env | xargs)
```

Variables disponibles:

- `BLNK_BASE_URL` (défaut: `http://localhost:5001`)
- `BLNK_KEY` (optionnel, requis si Blnk est en mode secure)

## Commandes disponibles

- `npm run app:seed`
	- Initialise le contexte métier (ledger + identités + balances).

- `npm run app:catalog`
	- Affiche le catalogue produits.

- `npm run app:topup -- <montantXOF>`
	- Crédite le wallet client.
	- Exemple: `npm run app:topup -- 50000`

- `npm run app:checkout -- <SKU> <quantite>`
	- Exécute le checkout et le payout vendeur.
	- Exemple: `npm run app:checkout -- TSHIRT-001 2`

- `npm run app:refund -- <ORDER_ID>`
	- Rembourse une commande payée.
	- Exemple: `npm run app:refund -- ord-1771765415148`

- `npm run app:report`
	- Affiche l'état global (soldes + commandes).

## Scénario complet (copier/coller)

```bash
npm run app:seed
npm run app:catalog
npm run app:topup -- 50000
npm run app:checkout -- TSHIRT-001 2
npm run app:report
```

Puis refund de la dernière commande:

```bash
ORDER_ID=$(node -e "import('./src/ecommerce/state.js').then(async ({readState})=>{const s=await readState(); console.log(s.orders[s.orders.length-1].orderId);})")
npm run app:refund -- "$ORDER_ID"
npm run app:report
```

## Données locales

- Fichier d'état: `.data/store-state.json`
- Ce fichier contient:
	- IDs Blnk (`ledger`, `identities`, `balances`)
	- historique `orders`
	- historique `transactions`

## Lecture des montants

Le `report` affiche deux vues:

- `walletBalancesMinor`: unité mineure (entiers Blnk)
- `walletBalancesMajor`: unité métier (XOF)

Avec `precision = 100`, on a: `major = minor / 100`.

## Notes importantes

- Le traitement Blnk est asynchrone (queue). Le code attend l'application des écritures avant de continuer.
- En environnement de test, certains flux utilisent `allow_overdraft: true` pour éviter les blocages d'ordre de traitement.
- Ce POC est volontairement simple (CLI) pour démontrer le workflow financier métier.

## Fichiers clés

- `src/ecommerce/app.js` : orchestration des cas d'usage
- `src/ecommerce/catalog.js` : catalogue produit
- `src/ecommerce/state.js` : persistance locale
- `src/blnk-client.js` : client HTTP Blnk
