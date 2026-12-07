"use strict";

function initExamDial(onChange, hasAnswers) {
  const dial = document.getElementById("exam-dial");
  const track = document.getElementById("dial-track");
  const heading = document.getElementById("exam-heading");
  const picker = document.getElementById("exam-picker");
  const pickerList = document.getElementById("exam-picker-list");
  const confirmLeave = document.getElementById("confirm-leave");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let selected = EXAMS.findIndex(exam => exam.id === INITIAL_EXAM);
  let position = selected;
  let animation = 0;
  let drag = null;
  let swiped = false;
  let width = 0;
  let pendingSelection = null;
  const wrap = index => ((index % EXAMS.length) + EXAMS.length) % EXAMS.length;
  const distanceAround = distance => wrap(distance + EXAMS.length / 2) - EXAMS.length / 2;

  const buttons = EXAMS.map(exam => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dial-item";
    button.dataset.exam = exam.id;
    button.textContent = exam.title;
    track.append(button);
    return button;
  });
  const choices = EXAMS.map((exam, index) => {
    const button = document.createElement("button");
    const title = document.createElement("span");
    const pages = document.createElement("span");
    button.type = "button";
    button.className = "picker-choice";
    title.textContent = exam.title;
    pages.textContent = `pp. ${exam.pages[0]}–${exam.pages[1]}`;
    pages.className = "picker-pages";
    button.append(title, pages);
    button.addEventListener("click", () => {
      picker.close();
      requestSelection(index);
    });
    pickerList.append(button);
    return button;
  });

  function openPicker() {
    if (picker.open) return;
    picker.showModal();
    choices[selected].focus({ preventScroll: true });
    choices[selected].scrollIntoView({ block: "center" });
  }

  picker.addEventListener("click", event => {
    if (event.target !== picker) return;
    const { left, right, top, bottom } = picker.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      picker.close();
    }
  });
  picker.addEventListener("keydown", event => {
    if (event.key === "Escape") event.stopPropagation();
  });

  function redraw() {
    for (const [index, button] of buttons.entries()) {
      const distance = distanceAround(index - position);
      const step = Math.abs(distance);
      button.style.visibility = step < 1.77 ? "visible" : "hidden";
      if (step >= 1.77) continue;
      button.style.transform = `translate(-50%, -50%) translateX(${distance * width / 3}px)`;
    }
  }

  function layout() {
    width = dial.clientWidth;
    redraw();
  }

  function updateSelection() {
    for (const [index, button] of buttons.entries()) {
      const visible = Math.abs(distanceAround(index - selected)) <= 1;
      button.tabIndex = -1;
      button.ariaHidden = visible ? "false" : "true";
      if (index === selected) {
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", picker.id);
      } else {
        button.removeAttribute("aria-haspopup");
        button.removeAttribute("aria-controls");
      }
      for (const entry of [button, choices[index]]) {
        if (index === selected) entry.setAttribute("aria-current", "true");
        else entry.removeAttribute("aria-current");
      }
    }
    const exam = EXAMS[selected];
    heading.textContent = exam.title;
    document.title = `M-Pick 리스닝왕 | ${exam.title}`;
    onChange(exam);
  }

  function select(index) {
    cancelAnimationFrame(animation);
    const next = wrap(index);
    const from = position;
    const delta = distanceAround(next - from);
    if (next !== selected) {
      const focusWasOnPreviousTitle = buttons.includes(document.activeElement);
      selected = next;
      updateSelection();
      if (focusWasOnPreviousTitle) dial.focus({ preventScroll: true });
    }
    if (motion.matches || Math.abs(delta) < 0.005) {
      position = next;
      redraw();
      return;
    }
    const began = performance.now();
    function tick(now) {
      const fraction = Math.min(1, (now - began) / 350);
      const progress = 1 - (1 - fraction) ** 3;
      position = fraction === 1 ? next : from + delta * progress;
      redraw();
      if (fraction < 1) animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  }

  function requestSelection(index) {
    if (confirmLeave.open) return;
    const next = wrap(index);
    if (next === selected || !hasAnswers()) {
      select(next);
      return;
    }
    select(selected);
    pendingSelection = next;
    confirmLeave.returnValue = "";
    confirmLeave.showModal();
  }

  confirmLeave.addEventListener("close", () => {
    const next = pendingSelection;
    pendingSelection = null;
    if (confirmLeave.returnValue === "leave" && next !== null) select(next);
  });

  dial.addEventListener("keydown", event => {
    if (event.target === dial && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openPicker();
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    requestSelection(selected + (event.key === "ArrowRight" ? 1 : -1));
  });
  dial.addEventListener("click", event => {
    if (swiped && event.detail) {
      swiped = false;
      return;
    }
    const index = buttons.indexOf(event.target.closest(".dial-item"));
    if (index === selected) openPicker();
    else if (index !== -1) requestSelection(index);
  });

  dial.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(animation);
    swiped = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: position, moving: false };
  });
  dial.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const delta = event.clientX - drag.x;
    if (!drag.moving) {
      if (Math.abs(delta) < 7 || Math.abs(delta) < Math.abs(event.clientY - drag.y)) return;
      drag.moving = true;
      dial.setPointerCapture(event.pointerId);
    }
    const step = delta / (width / 3);
    position = drag.from - step;
    redraw();
  });
  dial.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    if (drag.moving) {
      swiped = true;
      const distance = event.clientX - drag.x;
      const threshold = Math.min(55, width * 0.12);
      const rounds = Math.abs(distance) < threshold ? 0 : Math.max(1, Math.round(Math.abs(distance) / (width / 3)));
      requestSelection(selected - Math.sign(distance) * rounds);
    } else if (Math.abs(distanceAround(position - selected)) > .005) {
      select(selected);
    }
    drag = null;
  });
  dial.addEventListener("pointercancel", event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    select(selected);
  });

  layout();
  updateSelection();
  new ResizeObserver(layout).observe(dial);
}
