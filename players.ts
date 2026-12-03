/**
 * Játékos-nyilvántartás. Az oldal ezeket írja ki:
 * blocksTraveled — megtett blokk
 * auraSkillsLevel — AuraSkills szint
 * hoursPlayed — játékban töltött óra
 * kills / deaths — K/D
 * Cseréld a tömböt, amikor a plugin exportja megérkezik.
 */
export type PlayerRecord = {
  name: string;
  blocksTraveled: number;
  auraSkillsLevel: number;
  hoursPlayed: number;
  kills: number;
  deaths: number;
  role: "Alapító" | "Őrség" | "Polgár";
};

export const players: PlayerRecord[] = [
  {
    name: "Nixios",
    blocksTraveled: 1284660,
    auraSkillsLevel: 78,
    hoursPlayed: 642,
    kills: 506,
    deaths: 141,
    role: "Alapító",
  },
  {
    name: "Hóvirág",
    blocksTraveled: 842110,
    auraSkillsLevel: 64,
    hoursPlayed: 418,
    kills: 190,
    deaths: 166,
    role: "Polgár",
  },
  {
    name: "Völgy",
    blocksTraveled: 610440,
    auraSkillsLevel: 55,
    hoursPlayed: 301,
    kills: 240,
    deaths: 188,
    role: "Őrség",
  },
  {
    name: "Moon",
    blocksTraveled: 455902,
    auraSkillsLevel: 49,
    hoursPlayed: 276,
    kills: 121,
    deaths: 98,
    role: "Polgár",
  },
  {
    name: "96Adam",
    blocksTraveled: 388014,
    auraSkillsLevel: 41,
    hoursPlayed: 190,
    kills: 260,
    deaths: 210,
    role: "Polgár",
  },
  {
    name: "Alex",
    blocksTraveled: 212775,
    auraSkillsLevel: 33,
    hoursPlayed: 124,
    kills: 74,
    deaths: 81,
    role: "Polgár",
  },
  {
    name: "Csend",
    blocksTraveled: 166320,
    auraSkillsLevel: 28,
    hoursPlayed: 96,
    kills: 40,
    deaths: 55,
    role: "Polgár",
  },
  {
    name: "Jeges",
    blocksTraveled: 98450,
    auraSkillsLevel: 19,
    hoursPlayed: 54,
    kills: 22,
    deaths: 31,
    role: "Polgár",
  },
];

export function formatCount(value: number): string {
  return new Intl.NumberFormat("hu-HU").format(value);
}

export function kdRatio(kills: number, deaths: number): string {
  if (deaths <= 0) return kills <= 0 ? "0.00" : kills.toFixed(2);
  return (kills / deaths).toFixed(2);
}

/** Helyi belépő, amíg a pluginos adatbázis nincs bekötve. A névnek a nyilvántartásban kell lennie. */
export const accountPassword = "snoway";

export function matchAccount(name: string, password: string): PlayerRecord | null {
  const wanted = name.trim().toLocaleLowerCase("hu");
  if (!wanted || password !== accountPassword) return null;
  return players.find((player) => player.name.toLocaleLowerCase("hu") === wanted) ?? null;
}

export function playerSentence(player: PlayerRecord): string {
  return `${player.name} ${formatCount(player.blocksTraveled)} blokkot tett meg, AuraSkillsben ${player.auraSkillsLevel}. szintű, ${formatCount(player.hoursPlayed)} órát játszott, a K/D aránya ${kdRatio(player.kills, player.deaths)}.`;
}
