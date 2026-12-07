"use strict";

const examGroups = [
  { id: "practice", name: "실전모의고사", rounds: Array.from({ length: 18 }, (_, index) => index + 1) },
  { id: "advanced", name: "고난도 실전모의고사", rounds: [1, 2] },
];
const INITIAL_EXAM = "practice-17";
const practicePages = [
  [46, 51], [54, 59], [62, 67], [72, 77], [80, 85], [88, 93],
  [98, 103], [106, 111], [114, 119], [124, 129], [132, 137], [140, 145],
  [150, 155], [158, 163], [166, 171], [176, 181], [184, 189], [192, 197],
];
const advancedPages = [[202, 209], [212, 219]];
const EXAMS = examGroups.flatMap(group => group.rounds.map((round, index) => ({
  id: `${group.id}-${round}`,
  title: `${group.name} ${round}회`,
  pages: (group.id === "practice" ? practicePages : advancedPages)[index],
})));
const EXAM_CONTENT = {
  "practice-17": { lines: DICTATION, mp3: DICTATION_MP3 },
};

async function loadExamContent(id) {
  if (EXAM_CONTENT[id]) return EXAM_CONTENT[id];
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `exams/${id}.js`;
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = () => { script.remove(); reject(new Error(`Unable to load ${id}`)); };
    document.head.append(script);
  });
  if (!EXAM_CONTENT[id]) throw new Error(`Missing content for ${id}`);
  return EXAM_CONTENT[id];
}
