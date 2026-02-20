# Cricket Next Frontend

This Next.js app uses the Express backend only.

## Environment

Create `web/.env.local` (or copy from `.env.example`) with:

```bash
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
```

## How To Run

1. Start backend:
```bash
cd api
npm run dev
```
2. Start frontend:
```bash
cd web
npm install
npm run dev
```

Frontend URL: `http://localhost:3000`

## Manual Test Checklist

1. Open `/` and confirm tournaments load from Express.
2. Open `/scorer/create-tournament`, create a tournament with PIN and optional uploaded logo image.
3. Open `/scorer`, select tournament from dropdown, login with PIN, confirm redirect to `/scorer/tournaments/[tid]`.
4. On scorer dashboard, switch tabs (`Overview`, `Teams`, `Matches`, `Standings`, `Stats`) and refresh the page to confirm `?tab=` persistence.
5. Teams tab: create a team with name + players (+ optional logo upload), edit players inline, and change team logo.
6. Matches tab: create a match, run inline `Do Toss` and `Start Innings` with striker/non-striker/bowler selections.
7. Matches tab: delete a match using toast confirm; confirm list refreshes.
8. Scorer dashboard Danger Zone: delete tournament using toast confirm; confirm redirect to `/scorer`.
9. Admin flow: `/admin/login` then `/admin`, list tournaments and delete one using toast confirm.
10. Open `/tournaments/[tid]` and `/matches/[mid]` in another tab and verify socket-driven updates refresh dashboard/match data.
