// Simple leaderboard using localStorage
const LB_KEY = "space_game_leaderboard";
const NAME_KEY = "space_game_playerName";

export function getLeaderboard() {
    try {
        const raw = localStorage.getItem(LB_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (e) {
        return [];
    }
}

export function saveScore(name, score) {
    if (!name) return getLeaderboard();
    const lb = getLeaderboard();
    const now = new Date().toISOString();
    const idx = lb.findIndex((e) => e.name === name);

    if (idx !== -1) {
        if (score > lb[idx].score) {
            lb[idx].score = score;
            lb[idx].date = now;
        }
    } else {
        lb.push({ name, score, date: now });
    }

    lb.sort((a, b) => b.score - a.score);
    if (lb.length > 10) lb.length = 10;

    try {
        localStorage.setItem(LB_KEY, JSON.stringify(lb));
    } catch (e) {
        // ignore
    }

    return lb;
}

export function clearLeaderboard() {
    try {
        localStorage.removeItem(LB_KEY);
    } catch (e) {}
    return [];
}

export function getPlayerName() {
    try {
        return localStorage.getItem(NAME_KEY);
    } catch (e) {
        return null;
    }
}

export function setPlayerName(name) {
    try {
        localStorage.setItem(NAME_KEY, name);
    } catch (e) {}
    return name;
}
