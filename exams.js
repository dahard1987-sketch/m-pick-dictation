"use strict";

const examGroups = [
  { id: "practice", name: "실전모의고사", rounds: Array.from({ length: 18 }, (_, index) => index + 1) },
  { id: "advanced", name: "고난도 실전모의고사", rounds: [1, 2] },
];
const INITIAL_EXAM = "practice-1";
const practicePages = [
  [46, 51], [54, 59], [62, 67], [72, 77], [80, 85], [88, 93],
  [98, 103], [106, 111], [114, 119], [124, 129], [132, 137], [140, 145],
  [150, 155], [158, 163], [166, 171], [176, 181], [184, 189], [192, 197],
];
const advancedPages = [[202, 209], [212, 219]];
const neungyuleExams = examGroups.flatMap(group => group.rounds.map((round, index) => ({
  id: `${group.id}-${round}`,
  title: `${group.name} ${round}회`,
  pages: (group.id === "practice" ? practicePages : advancedPages)[index],
})));
const requestedBook = new URLSearchParams(location.search).get("book");
const visangPageOffsets = new Map([["visang-level-1", 2], ["visang-level-2", 0]]);
const useVisang = visangPageOffsets.has(requestedBook);
const visangPageOffset = visangPageOffsets.get(requestedBook) ?? 0;
const visangPracticeStarts = [
  24, 32, 40, 48, 56, 66, 74, 82, 90, 98, 108, 116, 124, 132, 140, 150, 158, 166, 174, 182,
];
const visangExams = [
  { kind: "practice", title: "실전모의고사", starts: visangPracticeStarts },
  { kind: "advanced", title: "고난도 실전모의고사", starts: [192, 200] },
  { kind: "final", title: "Final Test", starts: [208, 216] },
].flatMap(({ kind, title, starts }) => starts.map((start, index) => ({
  id: `${kind}-${index + 1}`,
  title: `${title} ${index + 1}회`,
  pages: [start + visangPageOffset, start + visangPageOffset + 5],
})));
const EXAMS = useVisang ? visangExams : neungyuleExams;
const EXAM_CONTENT = {};
const examLoads = new Map();
const scriptLoads = new Map();

function loadExamScript(path) {
  if (scriptLoads.has(path)) return scriptLoads.get(path);
  const request = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = path;
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = () => {
      script.remove();
      scriptLoads.delete(path);
      reject(new Error(`Unable to load ${path}`));
    };
    document.head.append(script);
  });
  scriptLoads.set(path, request);
  return request;
}

async function loadExamSource(id) {
  if (useVisang) {
    await loadExamScript(`exams/${requestedBook}/${id}.js`);
  } else if (id === "practice-17") {
    await Promise.all([loadExamScript("script-data.js"), loadExamScript("assets/audio-data.js")]);
    EXAM_CONTENT[id] = { lines: DICTATION, mp3: DICTATION_MP3 };
  } else {
    await loadExamScript(`exams/${id}.js`);
  }
  if (!EXAM_CONTENT[id]) throw new Error(`Missing content for ${id}`);
  return EXAM_CONTENT[id];
}

async function loadExamContent(id) {
  if (EXAM_CONTENT[id]) return EXAM_CONTENT[id];
  if (!examLoads.has(id)) {
    const request = loadExamSource(id).finally(() => examLoads.delete(id));
    examLoads.set(id, request);
  }
  return examLoads.get(id);
}
