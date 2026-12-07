# og

Tu asistente de escritorio. Desde el 2026-11-23 se despierta por voz: di
**"Oye og"** (o "Hey og") y aparece al centro de la pantalla escuchándote.

## Empezar (un comando)

```powershell
& "$env:LOCALAPPDATA\Programs\og-avatar\iniciar-og.cmd"
```

Eso es todo. La primera vez descarga el oído (unos 40 MB; tarda un par de
minutos), deja og arrancando con Windows y la abre. Desde ahí og vive en la
bandeja (junto al reloj) escuchando, también después de reiniciar el PC.

## Cómo se usa

- **"Oye og"** (experimental, apagado por defecto: hoy casi no despierta, ver
  `docs/voz/evaluacion-despertar.md`; se enciende en el menú) → suena un *tilín*, el panel aparece al centro en tamaño compacto
  (orbe y chat; si abres el tablero crece) y og te escucha.
  Puedes decirlo todo de corrido: *"Oye og, ¿qué hora es?"*.
- Después de responder, og espera **5 segundos**: si no dices nada, se esconde
  sola; si sigues hablando, sigue la conversación.
- **Interrumpirla**: háblale encima. Baja la voz al tiro y, si eras tú, se calla
  y te escucha ("para" o "espera" la callan sin preguntar nada más).
- Si tocas la ventana (escribes o haces clic) durante la conversación, ya no se
  esconde sola.

## Pausar o apagar

- **Un clic en el chip** «Oye og» junto al nombre (arriba a la izquierda del panel):
  pausa 1 hora / vuelve a escuchar.
- **Bandeja** (clic derecho en el icono de og): *Escuchar «Oye og»*,
  *Pausar 1 hora*, *Arrancar con Windows*. El icono se pone gris cuando no escucha.
- Menú **⋮** de la ventana: lo mismo, más **Voz de og** y **Probar voz**.

## Privacidad

El audio del micrófono se procesa en este PC (Vosk + Whisper, locales). A
Claude solo le llega el texto de lo que le pides, como siempre. En pausa o
apagado, og cierra el micrófono.

## Si algo no anda

- *No me oye*: mira el chip. "sin micrófono" = Windows no le da un micrófono
  (revisa *Configuración → Privacidad → Micrófono → aplicaciones de escritorio*).
  "preparando oído" = aún descarga lo que necesita.
- *Se despierta sola*: cuéntaselo a og; el registro está en
  `%TEMP%\og-avatar\og.log` (líneas `oido:`).
- Pruebas: `pruebas\correr-pruebas.cmd` (no gastan la suscripción).
