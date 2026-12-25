# Praha Fashion Tycoon

A browser-based, original fashion empire simulation with an interactive procedural Three.js boutique.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open the URL printed by Vite. For production, run `npm run build` and serve `dist/`. Run simulation tests with `npm test`.

## Gameplay

Design a garment collection, choose quality and colour, manufacture stock, set prices and open your store for a day. Trends rotate weekly, seasons every 14 days. Sales depend on category, price, reputation, campaign activity, shop count, staff capacity and inventory. Expand your brand with marketing, runway shows, staff and additional boutiques. Reports track revenue, inventory and cash. Your game autosaves locally in your browser.

## Current scope

Version 0.1.0 is a playable foundation with stylized procedural 3D garments, racks, mannequins and animated visitors. No external models, paid APIs or server are needed. Boutique interiors visualise the first four collections; all collections are managed in the UI. Drag to rotate, scroll or pinch to zoom. This first release is intentionally limited to a single shop scene, day-by-day management and a local save.
