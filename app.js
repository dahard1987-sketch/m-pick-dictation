"use strict";

const questions = document.getElementById("questions");
const speed = document.getElementById("speed");
const speedValue = document.getElementById("speed-value");
const stop = document.getElementById("stop");
const pause = document.getElementById("pause");
const controls = document.querySelector(".controls");
const sheet = document.getElementById("exam-sheet");
const pending = document.getElementById("exam-pending");
const pendingSpace = new WeakSet();
const pointerFields = new Map();
const repeatTouches = new Set();
let tokens = [];
let blanks = [];
let currentView = null;
let examRequest = 0;
const audioError = document.getElementById("audio-error");
const answerStatus = document.getElementById("answer-status");
const media = new Audio();
media.preservesPitch = true;

let active = null;
let start = null;
let end = null;
let lastTap = null;
let currentQuestion = null;
let repeatControl = null;
let playing = null;
let requestId = 0;
let frame = 0;
let speedDrag = null;
let mouseRange = null;
let suppressRangeClick = false;
let pendingTouchRange = null;

const number = value => String(value).padStart(2, "0");

function configureRepeatButton(button, first, last, label) {
  button.type = "button";
  button.disabled = last < first;
  if (button.disabled) return;
  button.dataset.repeatStart = first;
  button.dataset.repeatEnd = last;
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", "false");
  button.title = label;
}

function buildExam(content, announcements) {
  const body = document.createElement("div");
  const tokens = [];
  const blanks = [];
  const sections = [];

  for (const [questionIndex, lines] of content.lines.entries()) {
    const label = number(questionIndex + 1);
    const section = document.createElement("article");
    const heading = document.createElement("h2");
    const questionButton = document.createElement("button");
    const dialogue = document.createElement("div");
    const questionStart = tokens.length;

    section.id = `q-${label}`;
    section.className = "question";
    section.setAttribute("aria-labelledby", `label-${label}`);
    heading.id = `label-${label}`;
    questionButton.className = "question-number";
    questionButton.textContent = label;
    heading.append(questionButton);
    for (const [speaker, items] of lines) {
      const row = document.createElement("div");
      const marker = document.createElement("button");
      const firstIndex = tokens.length;
      const words = document.createElement("div");
      row.className = "turn";
      marker.className = "speaker";
      marker.textContent = `${speaker}:`;
      words.className = "words";
      words.lang = "en";

      let blankWord = 0;
      const blankGroups = [];
      let blankGroup = null;
      let leading = [];
      let previousRecorded = false;
      function appendBetweenWords(text) {
        if (!text) return;
        const gap = document.createElement("span");
        gap.textContent = text;
        words.append(gap);
        leading.push(gap);
      }
      for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
        const item = items[itemIndex];
        if (typeof item === "string") {
          appendBetweenWords(item);
          continue;
        }
        const [word, from, to, blank, groupStart, answer] = item;
        const following = items[itemIndex + 1];
        const punctuation = typeof following === "string" ? following.match(/^[.,!?]+/)?.[0] || "" : "";
        const cluster = document.createElement("span");
        cluster.className = "token-cluster";
        if (groupStart) {
          const index = document.createElement("sup");
          const button = document.createElement("button");
          index.className = "blank-index";
          button.className = "blank-repeat";
          button.textContent = `${blank})`;
          index.append(button);
          cluster.append(index, " ");
          blankGroup = { button, first: tokens.length, last: tokens.length - 1, label: `${label}번 빈칸 ${blank} 구절 반복` };
          blankGroups.push(blankGroup);
          blankWord = 0;
        }
        const element = document.createElement(from === null ? "span" : blank ? "input" : "button");
        if (from === null) {
          element.className = "unrecorded";
          element.textContent = word;
        } else {
          element.className = blank ? "token blank" : "token";
          element.type = blank ? "text" : "button";
          element.dataset.index = tokens.length;
          tokens.push({ element, cluster, leading: previousRecorded ? leading : [], section, from, to, answer, index: tokens.length });
        }
        previousRecorded = from !== null;
        leading = [];
        if (blank) {
          if (blankGroup && from !== null) blankGroup.last = tokens.length - 1;
          blankWord++;
          element.dataset.blankOrder = blanks.length;
          blanks.push(element);
          element.autocomplete = "off";
          element.autocapitalize = "off";
          element.spellcheck = false;
          element.maxLength = 32;
          element.setAttribute("aria-label", `빈칸 ${blank}의 ${blankWord}번째 단어`);
          element.setAttribute("enterkeyhint", "next");
        } else {
          element.textContent = word;
          if (word.startsWith("www.")) element.classList.add("site-address");
        }
        cluster.append(element, punctuation);
        words.append(cluster);
        if (punctuation) {
          appendBetweenWords(following.slice(punctuation.length));
          itemIndex++;
        }
      }
      for (const group of blankGroups) configureRepeatButton(group.button, group.first, group.last, group.label);
      configureRepeatButton(marker, firstIndex, tokens.length - 1, `${label}번 ${speaker}: 대사 반복`);
      row.append(marker, words);
      dialogue.append(row);
    }
    configureRepeatButton(questionButton, questionStart, tokens.length - 1, `${label}번 문항 전체 반복`);
    section.append(heading, dialogue);
    body.append(section);
    sections.push(section);
  }

  return { body, tokens, blanks, sections, announcements, mp3: content.mp3, decoded: null };
}

function showExam(exam) {
  const request = ++examRequest;
  stopPlayback();
  const content = EXAM_CONTENT[exam.id];
  answerStatus.textContent = "";
  audioError.hidden = true;
  function display(record) {
    if (request !== examRequest) return;
    currentView = buildExam(record, record.announcements ?? EXAM_ANNOUNCEMENTS[exam.id]);
    tokens = currentView.tokens;
    blanks = currentView.blanks;
    questions.replaceChildren(currentView.body);
    sheet.hidden = false;
    pending.hidden = true;
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
    if (typeof requestIdleCallback === "function") requestIdleCallback(preload, { timeout: 350 });
    else setTimeout(preload, 0);
  }
  if (content) {
    display(content);
    return;
  }
  questions.replaceChildren();
  currentView = null;
  tokens = [];
  blanks = [];
  sheet.hidden = true;
  pending.textContent = "자료를 불러오는 중…";
  pending.hidden = false;
  loadExamContent(exam.id).then(display).catch(() => {
    if (request === examRequest) pending.textContent = "자료를 열 수 없습니다.";
  });
}

const consonantKeys = "r R s e E f a q Q t T d w W c z x v g".split(" ");
const vowelKeys = "k o i O j p u P h hk ho hl y n nj np nl b m ml l".split(" ");
const finalKeys = " r R rt s sw sg e f fr fa fq ft fx fv fg a q qt t T d w c z x v g".split(" ");
const jamoKeys = new Map([
  ...[..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"].map((jamo, index) => [jamo, consonantKeys[index]]),
  ...[..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"].map((jamo, index) => [jamo, vowelKeys[index]]),
  ...[..."ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ"].map((jamo, index) => [jamo, ["rt", "sw", "sg", "fr", "fa", "fq", "ft", "fx", "fv", "fg", "qt"][index]]),
]);

function englishKeystrokes(value) {
  return value.replace(/[가-힣ㄱ-ㅣᄀ-하-ᅵᆨ-ᇂ]/g, character => {
    if (jamoKeys.has(character)) return jamoKeys.get(character);
    const point = character.codePointAt(0);
    if (point >= 0xac00) {
      const syllable = point - 0xac00;
      return consonantKeys[Math.floor(syllable / 588)] +
        vowelKeys[Math.floor(syllable / 28) % 21] + finalKeys[syllable % 28];
    }
    if (point >= 0x11a8) return finalKeys[point - 0x11a7];
    if (point >= 0x1161) return vowelKeys[point - 0x1161];
    return consonantKeys[point - 0x1100];
  });
}

function convertField(field) {
  const converted = englishKeystrokes(field.value);
  if (converted === field.value) return;
  const first = englishKeystrokes(field.value.slice(0, field.selectionStart ?? field.value.length)).length;
  const last = englishKeystrokes(field.value.slice(0, field.selectionEnd ?? field.value.length)).length;
  field.value = converted;
  field.setSelectionRange(first, last);
}

function normalizeAnswer(value) {
  return value.normalize("NFKC").trim().replace(/[’‘]/g, "'").toLowerCase();
}

function clearGrade(field) {
  delete field.dataset.grade;
  field.classList.remove("correct", "correct-flash", "wrong-flash");
  field.removeAttribute("aria-invalid");
}

function retryWrongAnswer(field) {
  if (field.dataset.grade !== "wrong") return;
  field.value = "";
  clearGrade(field);
  answerStatus.textContent = "";
}

function grade(field) {
  if (field.dataset.grade) return field.dataset.grade;
  convertField(field);
  const value = normalizeAnswer(field.value);
  if (!value) return;
  const expected = tokens[Number(field.dataset.index)].answer;
  const correct = value === normalizeAnswer(expected);
  field.dataset.grade = correct ? "correct" : "wrong";
  if (correct) {
    field.readOnly = true;
    field.tabIndex = -1;
    field.classList.add("correct", "correct-flash");
  } else {
    field.classList.add("wrong-flash");
    field.setAttribute("aria-invalid", "true");
  }
  answerStatus.textContent = correct ? "정답" : "오답";
  return field.dataset.grade;
}

function nextEditableBlank(field, direction) {
  let index = Number(field.dataset.blankOrder) + direction;
  while (blanks[index]?.readOnly) index += direction;
  return blanks[index];
}

function advanceBlank(field) {
  const next = nextEditableBlank(field, 1);
  if (next) next.focus();
  else field.blur();
}

questions.addEventListener("focusin", event => {
  if (event.target.matches("input.blank") && ![...pointerFields.values()].includes(event.target)) {
    retryWrongAnswer(event.target);
  }
});
questions.addEventListener("focusout", event => {
  if (event.target.matches("input.blank")) grade(event.target);
});
questions.addEventListener("input", event => {
  const field = event.target;
  if (!field.matches("input.blank") || field.readOnly) return;
  lastTap = null;
  clearGrade(field);
  answerStatus.textContent = "";
  if (event.isComposing) return;
  convertField(field);
  if (event.data === " " && field.value.endsWith(" ")) {
    field.value = field.value.trimEnd();
    grade(field);
    advanceBlank(field);
  }
});
questions.addEventListener("compositionend", event => {
  const field = event.target;
  if (!field.matches("input.blank")) return;
  queueMicrotask(() => {
    const advance = pendingSpace.delete(field);
    if (field.readOnly) return;
    convertField(field);
    if (!advance || document.activeElement !== field) return;
    field.value = field.value.trimEnd();
    grade(field);
    advanceBlank(field);
  });
});
questions.addEventListener("animationend", event => {
  if (event.animationName === "wrong-ink") event.target.classList.remove("wrong-flash");
  if (event.animationName === "correct-glow") event.target.classList.remove("correct-flash");
});
questions.addEventListener("keydown", event => {
  const field = event.target;
  if (!field.matches("input.blank") || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.isComposing) {
    if (event.code === "Space") pendingSpace.add(field);
    return;
  }
  if (event.key === " ") {
    event.preventDefault();
    grade(field);
    advanceBlank(field);
    return;
  }
  if (event.key !== "Enter" && event.key !== "Tab") return;
  const result = grade(field);
  const increment = event.key === "Tab" && event.shiftKey ? -1 : 1;
  const next = nextEditableBlank(field, increment);
  if (event.key === "Enter") {
    event.preventDefault();
    if (result === "correct") advanceBlank(field);
  } else if (next) {
    event.preventDefault();
    next.focus();
  }
});
document.addEventListener("pointerdown", event => {
  if (event.isPrimary) suppressRangeClick = false;
  const field = event.target.closest("input.blank");
  if (field) pointerFields.set(event.pointerId, field);
  else if (document.activeElement?.matches("input.blank")) document.activeElement.blur();
});
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, event => {
    const field = pointerFields.get(event.pointerId);
    if (!field) return;
    setTimeout(() => {
      if (pointerFields.get(event.pointerId) === field) pointerFields.delete(event.pointerId);
    }, 0);
  });
}

function highlight(token) {
  if (token === active) return;
  active?.element.classList.remove("active");
  active = token;
  active?.element.classList.add("active");
}

function setActiveQuestion(section, follow = false) {
  if (section === currentQuestion) return;
  currentQuestion?.classList.remove("playing");
  currentQuestion = section;
  section?.classList.add("playing");
  if (!section || !follow) return;
  const heading = section.querySelector("h2").getBoundingClientRect();
  if (heading.top < controls.getBoundingClientRect().bottom || heading.bottom > window.innerHeight) {
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ block: "start", behavior: reduceMotion ? "instant" : "smooth" });
  }
}

function questionAt(seconds) {
  const { announcements, sections } = currentView;
  const index = announcements.findLastIndex(onset => onset <= seconds);
  return sections[index] ?? null;
}

function tokenAt(seconds) {
  let low = 0;
  let high = tokens.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (tokens[middle].from <= seconds) low = middle + 1;
    else high = middle;
  }
  const token = tokens[low - 1];
  return token && seconds < token.to ? token : null;
}

function paintRepeatRange(first, last, enabled, className = "in-loop") {
  if (!first || !last) return;
  for (let i = first.index; i <= last.index; i++) {
    tokens[i].cluster.classList.toggle(className, enabled);
    if (i > first.index) {
      for (const gap of tokens[i].leading) gap.classList.toggle(className, enabled);
    }
  }
}

function markRepeat(first, last, control = null) {
  paintRepeatRange(start, end, false);
  start?.element.classList.remove("endpoint");
  end?.element.classList.remove("endpoint");
  start = first;
  end = last;
  repeatControl?.setAttribute("aria-pressed", "false");
  repeatControl = control;
  repeatControl?.setAttribute("aria-pressed", "true");
  start?.element.classList.add("endpoint");
  end?.element.classList.add("endpoint");
  paintRepeatRange(start, end, true);
}

function orderedRange(first, last) {
  return first.index <= last.index ? [first, last] : [last, first];
}

function repeatRange(first, last, control = null) {
  lastTap = null;
  const [left, right] = orderedRange(first, last);
  markRepeat(left, right, control);
  playFrom(left);
}

function tokenAtPoint(x, y) {
  const target = document.elementFromPoint(x, y);
  if (target?.closest("[data-repeat-start]")) return null;
  const cluster = target?.closest(".token-cluster");
  if (cluster) {
    const token = cluster.querySelector(".token");
    return token ? tokens[Number(token.dataset.index)] : null;
  }
  const words = target?.closest(".words");
  if (!words) return null;
  let nearest = null;
  let best = Infinity;
  for (const token of words.querySelectorAll(".token")) {
    const rect = token.getBoundingClientRect();
    const distance = Math.max(rect.left - x, x - rect.right, 0) +
      3 * Math.max(rect.top - y, y - rect.bottom, 0);
    if (distance < best) {
      nearest = token;
      best = distance;
    }
  }
  return nearest ? tokens[Number(nearest.dataset.index)] : null;
}

function cancelMouseRange() {
  if (mouseRange?.preview) {
    paintRepeatRange(...orderedRange(mouseRange.first, mouseRange.last), false, "range-preview");
    questions.classList.remove("range-dragging");
  }
  const pointer = mouseRange?.pointer;
  mouseRange = null;
  if (pointer !== undefined && questions.hasPointerCapture(pointer)) questions.releasePointerCapture(pointer);
}

questions.addEventListener("pointerdown", event => {
  if (event.pointerType !== "mouse" || event.button !== 0) return;
  const first = tokenAtPoint(event.clientX, event.clientY);
  if (first) mouseRange = { pointer: event.pointerId, first, last: first, x: event.clientX, y: event.clientY, preview: false };
});

window.addEventListener("pointermove", event => {
  const drag = mouseRange;
  if (!drag || drag.pointer !== event.pointerId) return;
  if (!(event.buttons & 1)) {
    cancelMouseRange();
    return;
  }
  const target = tokenAtPoint(event.clientX, event.clientY);
  if (!target || target === drag.last) return;
  if (!drag.preview) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
    drag.preview = true;
    questions.setPointerCapture(drag.pointer);
    questions.classList.add("range-dragging");
    window.getSelection()?.removeAllRanges();
  } else {
    paintRepeatRange(...orderedRange(drag.first, drag.last), false, "range-preview");
  }
  event.preventDefault();
  drag.last = target;
  paintRepeatRange(...orderedRange(drag.first, drag.last), true, "range-preview");
});

window.addEventListener("pointerup", event => {
  const drag = mouseRange;
  if (!drag || drag.pointer !== event.pointerId) return;
  cancelMouseRange();
  if (!drag.preview) return;
  suppressRangeClick = true;
  repeatRange(drag.first, drag.last);
});
window.addEventListener("pointercancel", event => {
  if (mouseRange?.pointer === event.pointerId) cancelMouseRange();
});
questions.addEventListener("lostpointercapture", event => {
  if (mouseRange?.pointer === event.pointerId) cancelMouseRange();
});
questions.addEventListener("dragstart", event => {
  if (mouseRange) event.preventDefault();
});

questions.addEventListener("touchstart", event => {
  if (event.touches.length !== 2 || repeatTouches.size) return;
  const left = event.touches[0];
  const right = event.touches[1];
  const first = tokenAtPoint(left.clientX, left.clientY);
  const last = tokenAtPoint(right.clientX, right.clientY);
  if (!first || !last || first === last) return;
  event.preventDefault();
  repeatTouches.add(left.identifier);
  repeatTouches.add(right.identifier);
  suppressRangeClick = true;
  pendingTouchRange = [first, last];
}, { passive: false });
for (const type of ["touchend", "touchcancel"]) {
  questions.addEventListener(type, event => {
    let handled = false;
    for (const touch of Array.from(event.changedTouches)) {
      if (repeatTouches.delete(touch.identifier)) handled = true;
    }
    if (!handled) return;
    if (event.cancelable) event.preventDefault();
    if (event.type === "touchend" && pendingTouchRange) repeatRange(...pendingTouchRange);
    pendingTouchRange = null;
  }, { passive: false });
}

async function loadAudio(mp3) {
  const bytes = typeof Uint8Array.fromBase64 === "function"
    ? Uint8Array.fromBase64(mp3)
    : Uint8Array.from(atob(mp3), character => character.charCodeAt(0));
  const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.buffer);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
  const samples = new Int16Array(buffer.length * channels.length);
  for (let channel = 0; channel < channels.length; channel++) {
    const source = channels[channel];
    for (let i = 0, target = channel; i < source.length; i++, target += channels.length) {
      samples[target] = Math.round(Math.max(-1, Math.min(1, source[i])) * 32767);
    }
  }
  return {
    pcm: new Blob([samples]),
    channels: channels.length,
    sampleRate: buffer.sampleRate,
    length: buffer.length,
  };
}

function waveHeader({ channels, sampleRate }, length) {
  const bytesPerFrame = channels * 2;
  const size = length * bytesPerFrame;
  const header = new DataView(new ArrayBuffer(44));
  header.setUint32(0, 0x52494646); // RIFF
  header.setUint32(4, 36 + size, true);
  header.setUint32(8, 0x57415645); // WAVE
  header.setUint32(12, 0x666d7420); // fmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * bytesPerFrame, true);
  header.setUint16(32, bytesPerFrame, true);
  header.setUint16(34, 16, true);
  header.setUint32(36, 0x64617461); // data
  header.setUint32(40, size, true);
  return header.buffer;
}

async function fadeEdge(audio, first, last, fadeIn) {
  const { pcm, channels } = audio;
  const samples = new Int16Array(await pcm.slice(first * channels * 2, last * channels * 2).arrayBuffer());
  for (let frame = 0; frame < last - first; frame++) {
    const fraction = frame / Math.max(1, last - first - 1);
    const position = fadeIn ? fraction ** 2 : 1 - fraction;
    const gain = (1 - Math.cos(Math.PI * position)) / 2;
    for (let channel = 0; channel < channels; channel++) {
      const index = frame * channels + channel;
      samples[index] = Math.round(samples[index] * gain);
    }
  }
  return samples;
}

async function cutAudio(audio, firstToken, lastToken) {
  const { pcm, channels, sampleRate, length } = audio;
  const toFrame = seconds => Math.round(seconds * sampleRate);
  const wordLength = firstToken.to - firstToken.from;
  // Give longer words a few more milliseconds of lead-in while keeping the
  // preceding sound low. Stop the tail before the next word's onset.
  const lead = Math.min(0.028, 0.009 + wordLength * 0.07);
  const first = Math.max(0, toFrame(firstToken.from - lead));
  const headEnd = toFrame(firstToken.from);
  const nextOnset = lastToken ? tokens[lastToken.index + 1]?.from ?? Infinity : Infinity;
  const last = lastToken ? toFrame(Math.min(lastToken.to + 0.005, nextOnset)) : length;
  const tailStart = lastToken ? Math.max(headEnd, last - toFrame(0.004)) : last;
  const [head, tail] = await Promise.all([
    fadeEdge(audio, first, headEnd, true),
    fadeEdge(audio, tailStart, last, false),
  ]);
  const body = pcm.slice(headEnd * channels * 2, tailStart * channels * 2);
  const frames = last - first;
  const cycle = frames / sampleRate;
  const repeats = lastToken ? Math.max(1, Math.ceil(0.65 / cycle)) : 1;
  // Keep very short loops in a continuous PCM stream so the media element
  // does not need to restart its decoder for every short word.
  const segments = [waveHeader(audio, frames * repeats)];
  for (let copy = 0; copy < repeats; copy++) segments.push(head, body, tail);
  const wave = new Blob(segments, { type: "audio/wav" });
  return { wave, offset: first / sampleRate, firstToken, cycle, loop: Boolean(lastToken) };
}

function stopSource() {
  if (playing) {
    media.pause();
    media.removeAttribute("src");
    media.load();
    URL.revokeObjectURL(playing.url);
    playing = null;
  }
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}

function updateHighlight() {
  frame = 0;
  if (!playing || media.paused) return;
  const elapsed = playing.loop ? media.currentTime % playing.cycle : media.currentTime;
  const position = Math.max(elapsed + playing.offset, playing.firstToken.from);
  setActiveQuestion(questionAt(position), true);
  highlight(tokenAt(position));
  frame = requestAnimationFrame(updateHighlight);
}

function syncPauseButton() {
  const paused = Boolean(playing && media.paused);
  const label = paused ? "이어 듣기" : "일시정지";
  pause.disabled = !playing;
  pause.classList.toggle("is-paused", paused);
  pause.setAttribute("aria-label", label);
  pause.title = label;
}

async function playFrom(selected, last = end) {
  const request = ++requestId;
  stopSource();
  syncPauseButton();
  setActiveQuestion(selected.section);
  highlight(selected);
  stop.disabled = false;
  try {
    const audio = await loadCurrentAudio();
    if (request !== requestId) return;
    const clip = await cutAudio(audio, selected, last);
    if (request !== requestId) return;
    audioError.hidden = true;
    const url = URL.createObjectURL(clip.wave);
    playing = { url, offset: clip.offset, firstToken: clip.firstToken, cycle: clip.cycle, loop: clip.loop };
    media.src = url;
    media.loop = clip.loop;
    media.playbackRate = Number(speed.value);
    await media.play();
  } catch {
    if (request !== requestId) return;
    stopPlayback();
    audioError.textContent = "음원을 재생할 수 없습니다.";
    audioError.hidden = false;
  }
}

questions.addEventListener("click", event => {
  if (suppressRangeClick && (event.detail > 0 || event.pointerType === "touch")) {
    event.preventDefault();
    return;
  }
  const repeatButton = event.target.closest("[data-repeat-start]");
  if (repeatButton) {
    repeatRange(tokens[Number(repeatButton.dataset.repeatStart)], tokens[Number(repeatButton.dataset.repeatEnd)], repeatButton);
    return;
  }
  const button = event.target.closest(".token");
  if (!button) return;
  if (button.matches("input.blank")) retryWrongAnswer(button);
  const token = tokens[Number(button.dataset.index)];
  const pointerClick = event.detail > 0 || event.pointerType === "touch";
  const doubleTap = pointerClick && lastTap?.token === token &&
    (event.detail === 2 || event.timeStamp - lastTap.at <= 500);
  lastTap = pointerClick && !doubleTap ? { token, at: event.timeStamp } : null;
  if (doubleTap) {
    event.preventDefault();
    markRepeat(token, null);
    playFrom(token, token);
    return;
  }
  // First taps inside a loop leave time for a second tap or for typing.
  if (end && token.index >= start.index && token.index <= end.index) return;
  if (token === start || (end && button.matches("input.blank"))) return;
  if (start && !end) {
    repeatRange(start, token);
    return;
  }
  if (end) markRepeat(null, null);
  playFrom(token);
});

function setSpeed(rate) {
  speed.value = rate;
  speedValue.value = `${rate.toFixed(2)}×`;
  speed.setAttribute("aria-valuetext", `${rate.toFixed(2)}배`);
  media.playbackRate = rate;
}

function rateAtPointer(clientX) {
  const { left, width } = speed.getBoundingClientRect();
  const inset = 8;
  const fraction = Math.max(0, Math.min(1, (clientX - left - inset) / (width - inset * 2)));
  return Number(speed.min) + fraction * (Number(speed.max) - Number(speed.min));
}

function setDragSpeed(rawRate, fast) {
  if (speedDrag.snap !== null && Math.abs(rawRate - speedDrag.snap) <= 0.045) {
    setSpeed(speedDrag.snap);
    return;
  }
  const nearest = Math.round(rawRate * 4) / 4;
  speedDrag.snap = fast || Math.abs(rawRate - nearest) <= 0.025 ? nearest : null;
  setSpeed(speedDrag.snap ?? Math.round(rawRate * 100) / 100);
}

speed.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  event.preventDefault();
  speed.focus({ preventScroll: true });
  speed.setPointerCapture(event.pointerId);
  const rate = rateAtPointer(event.clientX);
  const current = Number(speed.value);
  const snap = Number.isInteger(current * 4) ? current : null;
  speedDrag = { id: event.pointerId, x: event.clientX, time: event.timeStamp, snap };
  if (Math.abs(rate - current) > 0.07) setDragSpeed(rate, true);
});
for (const type of ["touchstart", "touchmove"]) {
  speed.addEventListener(type, event => event.preventDefault(), { passive: false });
}
speed.addEventListener("pointermove", event => {
  if (speedDrag?.id !== event.pointerId) return;
  const distance = Math.abs(event.clientX - speedDrag.x);
  const elapsed = Math.max(1, event.timeStamp - speedDrag.time);
  const coarse = distance >= 5 && distance / elapsed >= 0.65;
  speedDrag.x = event.clientX;
  speedDrag.time = event.timeStamp;
  setDragSpeed(rateAtPointer(event.clientX), coarse);
});
speed.addEventListener("lostpointercapture", event => {
  if (speedDrag?.id === event.pointerId) speedDrag = null;
});
speed.addEventListener("input", () => setSpeed(Number(speed.value)));

function stopPlayback() {
  requestId++;
  cancelMouseRange();
  repeatTouches.clear();
  pendingTouchRange = null;
  stopSource();
  highlight(null);
  setActiveQuestion(null);
  markRepeat(null, null);
  lastTap = null;
  stop.disabled = true;
  syncPauseButton();
}

stop.addEventListener("click", stopPlayback);
pause.addEventListener("click", async () => {
  const source = playing;
  if (!source) return;
  if (!media.paused) {
    media.pause();
    return;
  }
  try {
    await media.play();
  } catch (error) {
    if (playing !== source || error.name === "AbortError") return;
    audioError.textContent = "음원을 재생할 수 없습니다.";
    audioError.hidden = false;
  }
});
media.addEventListener("play", () => {
  if (!playing || media.paused) return;
  syncPauseButton();
  if (!frame) updateHighlight();
});
media.addEventListener("pause", syncPauseButton);
media.addEventListener("ended", () => {
  if (media.ended) stopPlayback();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !event.target.closest("dialog")) stopPlayback();
});

function loadCurrentAudio() {
  const view = currentView;
  if (!view.decoded) {
    view.decoded = loadAudio(view.mp3).catch(error => {
      view.decoded = null;
      throw error;
    });
  }
  return view.decoded;
}

function preload() {
  if (currentView) loadCurrentAudio().catch(() => {});
}

initExamDial(showExam, () => blanks.some(field => field.value.trim() !== ""));
