---
title: CashFlux
context: MPC Hacks
date: { start: "2026-05" }
recognition: Winner of Best Use of ElevenLabs and second place in the Brim Financial Challenge at MPC Hacks 2026
tools: [Python, Gemini, Flask]
summary: CashFlux is an expense review tool that uses AI to flag possible fraud in company card transactions.
outcome: We built the prototype in 24 hours at MPC Hacks. It placed second in the Brim Financial Challenge and won Best Use of ElevenLabs.
source: https://github.com/DoudGeorges/cashflux
evidence:
  kind: devpost
  url: https://devpost.com/software/mpc-hacks-2026
order: 2
---

I worked on the receipt reader. It uses Gemini to extract line items from a photo. CashFlux checks the total against the card charge and flags personal items or tips above the company limit.
