# ClassRescue — Timetable Emergency Room

Real-time college timetable disruption solver with rule-based + optional LLM parsing, substitute/room repair suggestions, preview/approve workflow, undo history, and WhatsApp notice generation.

## Setup (Hinglish)

1. Dependencies install karo:
   ```bash
   npm install
   ```
2. Optional LLM parsing ke liye `.env.example` ko `.env` mein copy karke apni API key daalo (agar unset rahe to built-in rule-based parser automatically use hota hai).
3. Development mode mein frontend + backend dono ek saath chalao:
   ```bash
   npm run dev:all
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5000`
4. Production build aur serve karne ke liye:
   ```bash
   npm run build
   npm run server
   ```
