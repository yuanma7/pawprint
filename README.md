# Pawprint 🐾

Log your dog’s walks, and find good places to go.

**[Try it](https://pawprint-inky.vercel.app)**. It’s made for phones, and you can continue as a guest without an account.

<p>
  <img src="docs/walks.png" width="250" alt="The Walks tab, with each dog’s total for the last 7 days and a list of past walks" />
  <img src="docs/nearby.png" width="250" alt="The Nearby map, with places near you and what they are like" />
  <img src="docs/place.png" width="250" alt="A place’s page, with off-leash rules, fencing, water and what people say about it" />
</p>

_Screenshots use made-up dogs and places._

## Why I made it

I wanted to learn CI/CD (testing and releasing code automatically) on something real. I chose an app for dog owners because two questions come up on every walk: **where have we been, and where should we go?**

Some answers are harder than “yes” or “no”. Around Melbourne, many off-leash areas are sports ovals, so dogs can run free except when there’s a game on. Pawprint is built to show that.

## What it does

- **Walks:** log the time, place, photos and which dogs came. See each dog’s week, with an optional reminder in the app.
- **Places:** save what a place is like for dogs, such as off-leash rules, fencing, water and shade.
- **Nearby:** find parks on a map and filter them. It starts with parks from Melbourne council websites and a few dog-friendly cafés and pubs, and other dog owners add to it.
- **Sharing:** share a place with your first name or anonymously. Notes can be reported, and an admin reviews them.
- **Works without a signal:** walks are saved on the phone first, and upload later.

Council rules can change, so always follow the signs at the park.

## How it’s built

| Part | Made with |
|---|---|
| App | TypeScript and Vite, without a framework |
| Accounts, database and photos | Supabase |
| Maps and place search | MapLibre, OpenFreeMap and Geoapify |
| Tests | Playwright, and PGlite for the database |
| Checks and hosting | GitHub Actions and Vercel |

**Privacy is enforced in the database**, not just hidden in the app. Walks, dogs and walk photos can only be read by their owner, and the app never receives which account wrote an anonymous note. The tests try to break these rules. Read the [privacy page](https://pawprint-inky.vercel.app/privacy.html) for more.

**Every pull request runs about 150 tests**, split into three jobs at the same time: the app, accounts and the database. Vercel also makes a preview to try before merging. Splitting the tests took the checks from over 10 minutes to under 2.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.

```sh
npm install
npm run dev
```

That’s enough to use the app as a guest would, on one device. For accounts, Nearby and place search:

1. Copy `.env.example` to `.env.local` and add your own Supabase and Geoapify keys.
2. Run the files in `supabase/migrations` in your Supabase project, in order.

To run the tests:

```sh
npx playwright install chromium
npm test
```

## About

Made by Yuan, one of a few small projects I’m building to see where they lead. I design it and decide what goes in, and build it with [Claude Code](https://claude.com/claude-code).

Ideas, problems or just want to say hello? Email [yuansoulcrafts@gmail.com](mailto:yuansoulcrafts@gmail.com).
