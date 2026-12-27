# Ajju FM

Pure India ke **Hindi** aur **Marathi** FM stations, aur pure **Maharashtra** ke sab live FM radio — ek hi premium, mobile-friendly website par.

Mere Aai Baba ❤️ Meri taakat, meri pehchan

## Kya khaas hai

- **Sirf chalne wale channel** — stations live directory (Radio Browser) se `hidebroken=true` ke saath aate hain, isliye jo channel band hai woh list mein dikhta hi nahi. Agar koi station play hote waqt fail ho jaye, to app use usi waqt hata kar agla station chala deta hai, aur woh station us device par dobara nahi dikhta.
- **Teen bade sections**
  - 🇮🇳 Hindi FM — Pure India
  - Marathi FM Radio
  - Maharashtra — All FM (Mumbai, Pune, Nagpur, Nashik, Kolhapur, Sambhajinagar, Solapur, Amravati, Thane… sheher ke hisaab se filter ke saath)
- **Smooth play** — turant connect, buffering indicator, auto-recovery, next/previous, sleep timer, lock-screen (Media Session) controls.
- **Mobile friendly** — bade tap targets, sticky bottom player, safe-area support, favourites aur recent bina login ke (device par save).
- **Search** — station ya sheher ke naam se khojo.

## Tech

Ek hi `index.html` — koi build step nahi. GitHub par push karo, Vercel apne aap deploy kar dega.

```
index.html      poori website (UI + player + station logic)
manifest.json   phone par app jaisa install karne ke liye
icon.svg        app icon
vercel.json     Vercel headers / clean URLs
```

## Deploy (GitHub → Vercel)

1. Ye files GitHub repo mein push karo (purana code hata kar).
2. Vercel project usi repo se connected rakho — push hote hi naya version live ho jayega.

## Design

Dark premium app design — orange waveform, "Live Online Radio" hero jismein
Mere Aai Baba ki photo hai, genre chips, photo-card station grid, full-screen
Playing screen aur bottom navigation (Home / Favourites / Stations / Playlist / Profile).
