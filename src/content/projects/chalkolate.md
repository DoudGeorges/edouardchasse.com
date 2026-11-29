---
title: Chalkolate
context: McGill CodeJam 16
date: { start: "2026-11" }
recognition: Winner of the "Undo Button" theme at McGill CodeJam 16
tools: [OpenCV, Python, Gemini]
summary: Chalkolate is a lecture assistant that checks math, physics and spelling in real time on boards, screens and videos.
outcome: The presenter can read a suggested fix or hear it aloud. Students can download the lecture notes in Markdown afterward. Our team won the Undo Button theme at McGill CodeJam 16.
source: https://github.com/DoudGeorges/chalkolate
evidence:
  kind: devpost
  url: https://devpost.com/software/chalkolate
socialImage:
  image: ../../assets/chalkolate.jpg
  alt: Corrections beside a handwritten equation and a circuit diagram on a whiteboard
order: 1
---

Chalkolate waits for a pause in writing before sending a frame to Gemini. Each correction comes back with coordinates, so the browser can place it beside the original word or equation.
