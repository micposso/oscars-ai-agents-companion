export type Nominees = Record<string, string[]>;
export type Ceremony = { year: number; categories: Nominees };

const ceremonies: Ceremony[] = [
  {
    year: 2026,
    categories: {
      "Best Picture": [
        "Bugonia",
        "F1",
        "Frankenstein",
        "Hamnet",
        "Marty Supreme",
        "One Battle after Another",
        "The Secret Agent",
        "Sentimental Value",
        "Sinners",
        "Train Dreams",
      ],
      "Actor in a Leading Role": [
        "Timothée Chalamet — Marty Supreme",
        "Leonardo DiCaprio — One Battle after Another",
        "Ethan Hawke — Blue Moon",
        "Michael B. Jordan — Sinners",
        "Wagner Moura — The Secret Agent",
      ],
      "Actor in a Supporting Role": [
        "Benicio Del Toro — One Battle after Another",
        "Jacob Elordi — Frankenstein",
        "Delroy Lindo — Sinners",
        "Sean Penn — One Battle after Another",
        "Stellan Skarsgård — Sentimental Value",
      ],
      "Actress in a Leading Role": [
        "Jessie Buckley — Hamnet",
        "Rose Byrne — If I Had Legs I'd Kick You",
        "Kate Hudson — Song Sung Blue",
        "Renate Reinsve — Sentimental Value",
        "Emma Stone — Bugonia",
      ],
      "Actress in a Supporting Role": [
        "Elle Fanning — Sentimental Value",
        "Inga Ibsdotter Lilleaas — Sentimental Value",
        "Amy Madigan — Weapons",
        "Wunmi Mosaku — Sinners",
        "Teyana Taylor — One Battle after Another",
      ],
      "Animated Feature Film": [
        "Arco",
        "Elio",
        "KPop Demon Hunters",
        "Little Amélie or the Character of Rain",
        "Zootopia 2",
      ],
      "Animated Short Film": [
        "Butterfly",
        "Forevergreen",
        "The Girl Who Cried Pearls",
        "Retirement Plan",
        "The Three Sisters",
      ],
      Casting: [
        "Hamnet",
        "Marty Supreme",
        "One Battle after Another",
        "The Secret Agent",
        "Sinners",
      ],
      Cinematography: [
        "Frankenstein",
        "Marty Supreme",
        "One Battle after Another",
        "Sinners",
        "Train Dreams",
      ],
      "Costume Design": [
        "Avatar: Fire and Ash",
        "Frankenstein",
        "Hamnet",
        "Marty Supreme",
        "Sinners",
      ],
      Directing: [
        "Chloé Zhao — Hamnet",
        "Josh Safdie — Marty Supreme",
        "Paul Thomas Anderson — One Battle after Another",
        "Joachim Trier — Sentimental Value",
        "Ryan Coogler — Sinners",
      ],
      "Documentary Feature Film": [
        "The Alabama Solution",
        "Come See Me in the Good Light",
        "Cutting through Rocks",
        "Mr. Nobody against Putin",
        "The Perfect Neighbor",
      ],
      "Documentary Short Film": [
        "All the Empty Rooms",
        "Armed Only with a Camera: The Life and Death of Brent Renaud",
        'Children No More: "Were and Are Gone"',
        "The Devil Is Busy",
        "Perfectly a Strangeness",
      ],
      "Film Editing": [
        "F1",
        "Marty Supreme",
        "One Battle after Another",
        "Sentimental Value",
        "Sinners",
      ],
      "International Feature Film": [
        "The Secret Agent (Brazil)",
        "It Was Just an Accident (France)",
        "Sentimental Value (Norway)",
        "Sirāt (Spain)",
        "The Voice of Hind Rajab (Tunisia)",
      ],
      "Live Action Short Film": [
        "Butcher's Stain",
        "A Friend of Dorothy",
        "Jane Austen's Period Drama",
        "The Singers",
        "Two People Exchanging Saliva",
      ],
      "Makeup and Hairstyling": [
        "Frankenstein",
        "Kokuho",
        "Sinners",
        "The Smashing Machine",
        "The Ugly Stepsister",
      ],
      "Music (Original Score)": [
        "Jerskin Fendrix — Bugonia",
        "Alexandre Desplat — Frankenstein",
        "Max Richter — Hamnet",
        "Jonny Greenwood — One Battle after Another",
        "Ludwig Göransson — Sinners",
      ],
      "Music (Original Song)": [
        '"Dear Me" — Diane Warren: Relentless',
        '"Golden" — KPop Demon Hunters',
        '"I Lied To You" — Sinners',
        '"Sweet Dreams Of Joy" — Viva Verdi!',
        '"Train Dreams" — Train Dreams',
      ],
      "Production Design": [
        "Frankenstein",
        "Hamnet",
        "Marty Supreme",
        "One Battle after Another",
        "Sinners",
      ],
      Sound: ["F1", "Frankenstein", "One Battle after Another", "Sinners", "Sirāt"],
      "Visual Effects": [
        "Avatar: Fire and Ash",
        "F1",
        "Jurassic World Rebirth",
        "The Lost Bus",
        "Sinners",
      ],
      "Writing (Adapted Screenplay)": [
        "Bugonia — Will Tracy",
        "Frankenstein — Guillermo del Toro",
        "Hamnet — Chloé Zhao & Maggie O'Farrell",
        "One Battle after Another — Paul Thomas Anderson",
        "Train Dreams — Clint Bentley & Greg Kwedar",
      ],
      "Writing (Original Screenplay)": [
        "Blue Moon — Robert Kaplow",
        "It Was Just an Accident — Jafar Panahi",
        "Marty Supreme — Ronald Bronstein & Josh Safdie",
        "Sentimental Value — Joachim Trier",
      ],
    },
  },
];

export function getCeremony(year: number): Ceremony {
  const c = ceremonies.find((c) => c.year === year);
  if (!c) throw new Error(`No nominees found for year ${year}`);
  return c;
}

export function getNominees(year: number, category: string): string[] {
  const c = getCeremony(year);
  const nominees = c.categories[category];
  if (!nominees) {
    const available = Object.keys(c.categories).join(", ");
    throw new Error(`Category "${category}" not found. Available: ${available}`);
  }
  return nominees;
}

export function listCategories(year: number): string[] {
  return Object.keys(getCeremony(year).categories);
}
