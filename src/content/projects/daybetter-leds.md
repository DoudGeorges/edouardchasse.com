---
title: DayBetter BLE Controller
context: Independent
date: { start: "2026-05" }
tools: [Bluetooth Low Energy, Raspberry Pi, Python]
summary: A local controller for DayBetter LED strips uses a reverse-engineered Bluetooth Low Energy protocol to change the lights from a browser.
outcome: Phones and laptops on the same network can control the strip and see each other's changes. If the strip disconnects, the server reapplies the latest settings when it reconnects.
source: https://github.com/DoudGeorges/daybetter-leds
order: 4
---

I decoded the LED controller's commands for color, brightness and effects. A Raspberry Pi keeps the Bluetooth connection open while a FastAPI server translates browser requests into packets and sends state updates over WebSockets.
