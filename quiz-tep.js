/*
 * quiz-tep.js – OTÁZKY KVÍZU O MĚŘENÍ TEPU
 *
 * Jen seznam otázek pro stránku tep.html. Pravidla kvízu (míchání,
 * vyhodnocení, skóre) jsou společná pro všechny moduly v souboru quiz.js.
 * Popis polí u otázky najdete v quiz-srdce.js.
 */

const QUIZ_QUESTIONS = [
  {
    id: "count-30",
    question: "Za 30 sekund jste na zápěstí napočítali 38 úderů. Jaký máte tep?",
    options: [
      { id: "a", text: "38 tepů za minutu" },
      { id: "b", text: "68 tepů za minutu" },
      { id: "c", text: "76 tepů za minutu" },
      { id: "d", text: "114 tepů za minutu" },
    ],
    correct: "c",
    explanation:
      "Tep je počet úderů za minutu. 30 sekund je půl minuty, " +
      "takže výsledek vynásobíme dvěma: 38 × 2 = 76.",
    chapter: { id: "zpusoby", name: "Čtyři způsoby měření" },
  },
  {
    id: "chest-strap",
    question: "Co zachytí hrudní pás, když měří tep?",
    options: [
      { id: "a", text: "Elektrický signál, který řídí stahy srdce" },
      { id: "b", text: "Zvuk srdce („lub-dub“)" },
      { id: "c", text: "Teplotu kůže" },
      { id: "d", text: "Jak moc se hrudník při dýchání zvedá" },
    ],
    correct: "a",
    explanation:
      "Hrudní pás má elektrody jako malé EKG. Zachytí elektrický signál " +
      "ze sinusového uzlu, a proto je nejpřesnější.",
    chapter: { id: "zpusoby", name: "Čtyři způsoby měření" },
  },
  {
    id: "watch-light",
    question: "Jak měří tep běžné hodinky na zápěstí?",
    options: [
      { id: "a", text: "Svítí do kůže a měří, kolik světla se vrátí" },
      { id: "b", text: "Počítají kroky a z nich tep odhadnou" },
      { id: "c", text: "Měří tlak řemínku na zápěstí" },
      { id: "d", text: "Poslouchají srdce mikrofonem" },
    ],
    correct: "a",
    explanation:
      "Hodinky měří světlem (fotopletysmografie). Při každém úderu je v kůži " +
      "víc krve, ta pohltí víc světla, a hodinky to poznají.",
    chapter: { id: "zpusoby", name: "Čtyři způsoby měření" },
  },
  {
    id: "finger-darker",
    question: "Co se při každém úderu srdce stane s prstem na kameře s bleskem?",
    options: [
      { id: "a", text: "Nepatrně ztmavne" },
      { id: "b", text: "Nepatrně zezelená" },
      { id: "c", text: "Úplně zčerná" },
      { id: "d", text: "Nic, změna je jen v teplotě" },
    ],
    correct: "a",
    explanation:
      "Do prstu přiteče trochu víc krve a ta pohltí trochu víc světla. " +
      "Změna je tak malá, že ji vidí jen počítač, ne oko.",
    chapter: { id: "svetlo", name: "Tep ze světla" },
  },
  {
    id: "interval",
    question: "Program našel údery srdce vždy po 0,75 sekundy. Jaký je tep?",
    options: [
      { id: "a", text: "45 tepů za minutu" },
      { id: "b", text: "75 tepů za minutu" },
      { id: "c", text: "80 tepů za minutu" },
      { id: "d", text: "133 tepů za minutu" },
    ],
    correct: "c",
    explanation: "Tep = 60 ÷ čas mezi údery = 60 ÷ 0,75 = 80 tepů za minutu.",
    chapter: { id: "svetlo", name: "Tep ze světla" },
  },
  {
    id: "bytes",
    question: "Hodinky poslaly zprávu se dvěma bajty: 0 a 95. Jaký je tep?",
    options: [
      { id: "a", text: "0 – hodinky tep nenašly" },
      { id: "b", text: "95 tepů za minutu" },
      { id: "c", text: "950 tepů za minutu" },
      { id: "d", text: "Ze zprávy se to poznat nedá" },
    ],
    correct: "b",
    explanation:
      "První bajt jsou příznaky (0 = tep je v jednom bajtu a nic dalšího ve zprávě není). " +
      "Druhý bajt je samotný tep: 95.",
    chapter: { id: "bluetooth", name: "Jak hodinky posílají tep" },
  },
  {
    id: "max-hr",
    question: "Jaký maximální tep odhadne vzorec 220 − věk pro 14letého?",
    options: [
      { id: "a", text: "186" },
      { id: "b", text: "198" },
      { id: "c", text: "206" },
      { id: "d", text: "220" },
    ],
    correct: "c",
    explanation:
      "220 − 14 = 206. Přesnější vzorec 208 − 0,7 × věk by dal asi 198. " +
      "Obojí je jen odhad – skutečné maximum se u lidí liší.",
    chapter: { id: "max-tep", name: "Maximální tep" },
  },
  {
    id: "estimate",
    question: "Proč je maximální tep podle vzorce jen odhad?",
    options: [
      { id: "a", text: "Lidé stejného věku se v maximálním tepu liší i o 10–20 tepů" },
      { id: "b", text: "Maximální tep se každý den mění o polovinu" },
      { id: "c", text: "Vzorec platí jen pro profesionální sportovce" },
      { id: "d", text: "Vzorec nebere v úvahu, kolik je hodin" },
    ],
    correct: "a",
    explanation:
      "Vzorec dává průměr velké skupiny lidí. Konkrétní člověk může mít maximum " +
      "vyšší i nižší, proto berte zóny jako vodítko.",
    chapter: { id: "max-tep", name: "Maximální tep" },
  },
  {
    id: "zone-talk",
    question: "Běžíte a zvládnete přitom mluvit celými větami. Ve které zóně nejspíš jste?",
    options: [
      { id: "a", text: "Zóna 2 – lehká" },
      { id: "b", text: "Zóna 4 – těžká" },
      { id: "c", text: "Zóna 5 – maximální" },
      { id: "d", text: "Nad maximálním tepem" },
    ],
    correct: "a",
    explanation:
      "V zóně 2 (60–70 % maxima) je pohyb pohodový a dá se mluvit. " +
      "V zónách 4 a 5 se dýchá ztěžka a mluvit skoro nejde.",
    chapter: { id: "zony", name: "Tepové zóny" },
  },
  {
    id: "motion",
    question: "Proč hodinky při běhu občas ukážou nesmyslný tep?",
    options: [
      { id: "a", text: "Měření světlem ruší pohyb a posouvání hodinek na ruce" },
      { id: "b", text: "Při běhu srdce chvíli vůbec nebije" },
      { id: "c", text: "Bluetooth při pohybu nefunguje" },
      { id: "d", text: "Pot změní barvu krve" },
    ],
    correct: "a",
    explanation:
      "Fotopletysmografie je citlivá na pohyb a na tlak na kůži. " +
      "Proto je při sportu přesnější hrudní pás, který měří elektricky.",
    chapter: { id: "omezeni", name: "Omezení měření" },
  },
];
