# Evaluacion del despertar "encendido" (corpus TTS)

Generado por `app/pruebas/evaluar_encendido.py` el 2026-12-09 09:39.
Cadena real del oido: Segmentador -> Vosk (gramatica) -> Whisper small (PROMPT_CONFIRMAR) -> confirmar.
13 voces edge-tts (CL, MX, AR, ES, PE, CO, multilingues); positivos a 0, -12 y -20 dB.

| | resultado |
|---|---|
| positivos que despiertan | 156/156 |
| a 0 dB | 52/52 |
| a -12 dB | 52/52 |
| a -20 dB | 52/52 |
| frase "Encendido." | 39/39 |
| frase "Encendido, ¿qué hora es?" | 39/39 |
| frase "Encendido, ¿cómo va el build?" | 39/39 |
| frase "Encendido. Abre el tablero." | 39/39 |
| negativos que despiertan (deben ser 0) | 1/130 |
| tele: despertares | 8 |
| ms por confirmacion de Whisper | 1894 |

## Fallos (lo que oyo Whisper)

- negativo `entendido__es-ES-AlvaroNeural`: ['Encendido. Gracias.']
- tele `tele_extra1_0`: ['Encendido el motor, el piloto esperó la señal.', 'Encendido. Apagado. Encendido. Así estuvo toda la noche.']
- tele `tele_extra1_1`: ['Encendido el motor, el piloto esperó la señal.', 'Encendido. Apagado. Encendido. Así estuvo toda la noche.']
- tele `tele_extra1_2`: ['Encendido el motor, el piloto esperó la señal.', 'Encendido, apagado, encendido, así estuvo toda la noche.']
- tele `tele_extra1_3`: ['Encendido el motor, el piloto esperó la señal.', 'Encendido. Apagado. Encendido. Así estuvo toda la noche.']

## Lectura

- **"encendido" despierta siempre:** 156/156, incluso a -20 dB. Con "Oye og", la mejor configuracion llegaba al 23 % (ver `evaluacion-despertar.md`), porque Whisper no escribe "og" y si escribe "encendido".
- **Frases trampa:** "encendido" en medio de la frase no despierta ("El horno quedó encendido", "¿Está encendido…?"). Tampoco despiertan "Encendí", "Enciende" ni "Encendedor". El unico falso es "Entendido, gracias" con la voz de España, que Whisper oyo como "Encendido. Gracias."
- **Tele:** la tele normal no despierta a og. Los 8 despertares vienen de dos frases trampa escritas a proposito para empezar con "Encendido" ("Encendido el motor…"). Una tele que diga eso al comienzo de una frase si lo despierta.
- **Costo de un falso despertar:** og abre un turno de voz. Por voz nada actua sin clic (ver `docs/seguridad.md`).
- **Limite:** son voces TTS con ruido sintetico, no la voz de Davis con su microfono. Falta la prueba en vivo.
