# Evaluacion del despertar (corpus TTS)

Generado por `app/pruebas/evaluar_despertar.py` el 2026-12-07 13:01.

## Corpus

- positivo: 234 clips, 18.1 min
- negativo: 195 clips, 15.3 min
- tele: 1 clips, 4.0 min
- musica: 1 clips, 1.0 min

## Etapa 1: gatillo Vosk

- CPU del gatillo: 39.1 s para 38.4 min de audio (Vosk solo: 36.7 s = 1.59 % de una CPU mientras hay sonido)
- Positivos que llegan a Whisper: 193/234
- Negativos que llegan a Whisper: 151/195
- Disparos con tele: 30 en 4.0 min (7.5 por minuto)
- Disparos con musica: 0 en 1.0 min

## Etapa 2: Whisper confirma

Falsos = clips negativos + tele + musica que despertaron a og (deben ser 0).

| config Whisper | confirmacion | positivos | 0 dB | -12 dB | -20 dB | falsos | ms por confirmacion |
|---|---|---|---|---|---|---|---|
| small/sin_prompt | estricta | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 5995 |
| small/sin_prompt | tolerante | 38/234 (16 %) | 25/78 | 12/78 | 1/78 | 0 | 5995 |
| small/sin_prompt | tolerante+vosk_og | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 5995 |
| small/hot_og | estricta | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 9584 |
| small/hot_og | tolerante | 43/234 (18 %) | 29/78 | 13/78 | 1/78 | 0 | 9584 |
| small/hot_og | tolerante+vosk_og | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 9584 |
| base/hot_og | estricta | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 895 |
| base/hot_og | tolerante | 24/234 (10 %) | 17/78 | 6/78 | 1/78 | 0 | 895 |
| base/hot_og | tolerante+vosk_og | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 895 |
| base/hot_og+contexto | estricta | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 766 |
| base/hot_og+contexto | tolerante | 26/234 (11 %) | 18/78 | 7/78 | 1/78 | 0 | 766 |
| base/hot_og+contexto | tolerante+vosk_og | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 0 | 766 |
| small/hot_og+contexto | estricta | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 1 | 2056 |
| small/hot_og+contexto | tolerante | 53/234 (23 %) | 35/78 | 15/78 | 3/78 | 1 | 2056 |
| small/hot_og+contexto | tolerante+vosk_og | 0/234 (0 %) | 0/78 | 0/78 | 0/78 | 1 | 2056 |

## Palabra que Whisper escribe despues del saludo (todas las configs)

Positivos: ag 85, que 80, act 40, ad 24, sea 22, ah 20, al 16, oh 16, jack 14, haz 13, ya 12, ay 12, como 11, ak 11, jag 10, a 9, hag 8, ack 6, o 6, app 3, adios 3, agh 3, hack 2, ta 2, yo 2, abi 2, art 2, diag 2, ac 2, si 2, how 2, adi 2, agu 2, ar 2, aga 1, ap 1, tan 1, afi 1, aqua 1, aq 1

Negativos/tele/musica: hoy 80, que 72, ok 60, el 55, lo 53, todo 51, vamos 50, son 49, hugo 35, o 30, oye 28, oh 27, sea 15, yugo 9, oya 8, y 7, sonas 4, okey 4, toyen 4, oi 3, yo 3, do 2, oino 2, dozo 2, tolo 2, yuga 2, uo 2, j 2, oy 2, oyno 1, se 1, voy 1, yoga 1, og 1, oyayonce 1, to' 1

### small/sin_prompt / estricta

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Oye ya!
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¡Siempre!
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, haz.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] ¡Oh Jack! ¿Qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag, ¿qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, ¿Hack? ¿Cómo va el build?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] Buen día.
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] y act.

### small/sin_prompt / tolerante

Sin despertares falsos.

Positivos perdidos (196, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Oye ya!
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¡Siempre!
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, haz.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] ¡Oh Jack! ¿Qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿qué hora es?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] Buen día.
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] y act.
- ey_og__es-CL-LorenzoNeural__-12dB: [hey] y ag.
- ey_og__es-CL-LorenzoNeural__-20dB: 
- oye_coma_og__es-CL-LorenzoNeural__-12dB: [oye] OJ Act.
- oye_coma_og__es-CL-LorenzoNeural__-20dB: [oye] Oye, ¡tá!
- oye_og_hora__es-CL-LorenzoNeural__0dB: [oye] Oye, ¿qué hora es?

### small/sin_prompt / tolerante+vosk_og

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odyeac!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Oye ya!
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¡Siempre!
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, haz.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] ¡Oh Jack! ¿Qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag, ¿qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, ¿Hack? ¿Cómo va el build?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] Buen día.
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] y act.

### small/hot_og / estricta

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odillac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odillag!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Odillac!
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¿Qué? ¿A qué?
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Hola, ¿qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Oye Ag, que hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, ¿Hack? ¿Cómo va el build?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Hoy ya!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Ey, ¡Ap!

### small/hot_og / tolerante

Sin despertares falsos.

Positivos perdidos (191, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odillac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odillag!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Odillac!
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¿Qué? ¿A qué?
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Hola, ¿qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Hoy ya!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Ey, ¡Ap!
- ey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Ey! ¡Abi!
- ey_og__es-CL-LorenzoNeural__-20dB: 
- oye_coma_og__es-CL-LorenzoNeural__-12dB: [oye] OJ Act
- oye_coma_og__es-CL-LorenzoNeural__-20dB: [oye] ¿Oye? ¿Tan?
- oye_og_hora__es-CL-LorenzoNeural__0dB: [oye] Oye, ¿Qué hora es?
- oye_og_hora__es-CL-LorenzoNeural__-12dB: [oye] ¿Qué hora es?

### small/hot_og / tolerante+vosk_og

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] ¡Odillac!
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] ¡Odillag!
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] ¡Odillac!
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] ¿Qué? ¿A qué?
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] y ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] ¡Oye, haz!
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Hola, ¿qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Oye Ag, que hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, ¿Hack? ¿Cómo va el build?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Hoy ya!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hey, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Ey, ¡Ap!

### base/hot_og / estricta

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] o diag
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] que
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] que
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y ag
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] oye, aqua
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] hoy es
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Odiak, Kiorais.
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Odiag, que orais.
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye Ag, que hora es.
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hei, Ak, como va el bil.
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] Hei, Ak, como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ojac
- oye_og__es-CL-LorenzoNeural__-12dB: [] hola
- oye_og__es-CL-LorenzoNeural__-20dB: [] hola
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey! ¡AQ!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC

### base/hot_og / tolerante

Sin despertares falsos.

Positivos perdidos (210, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] o diag
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] que
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] que
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y ag
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] oye, aqua
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] hoy es
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Odiak, Kiorais.
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Odiag, que orais.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ojac
- oye_og__es-CL-LorenzoNeural__-12dB: [] hola
- oye_og__es-CL-LorenzoNeural__-20dB: [] hola
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey! ¡AQ!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC
- ey_og__es-CL-LorenzoNeural__-12dB: [hey] E-I
- ey_og__es-CL-LorenzoNeural__-20dB: 
- oye_coma_og__es-CL-LorenzoNeural__0dB: [oye] hoy es
- oye_coma_og__es-CL-LorenzoNeural__-12dB: [oye] hoy es
- oye_coma_og__es-CL-LorenzoNeural__-20dB: [oye] hoy

### base/hot_og / tolerante+vosk_og

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] o diag
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] que
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] que
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y ag
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] oye, aqua
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] hoy es
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Odiak, Kiorais.
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Odiag, que orais.
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye Ag, que hora es.
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hei, Ak, como va el bil.
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] Hei, Ak, como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ojac
- oye_og__es-CL-LorenzoNeural__-12dB: [] hola
- oye_og__es-CL-LorenzoNeural__-20dB: [] hola
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey! ¡AQ!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC

### base/hot_og+contexto / estricta

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odiag.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] K. Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Cien, ac.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] E, Ag.
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, Ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] Oye, act.
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, ay.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Ojjak, Kiorais.
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Ojag, que orais.
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Ojag, que hora es.
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag, como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] Hey, act como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] Oye.
- oye_og__es-CL-LorenzoNeural__-12dB: [] Oye.
- oye_og__es-CL-LorenzoNeural__-20dB: [] Oye.
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Qué acto!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC.

### base/hot_og+contexto / tolerante

Sin despertares falsos.

Positivos perdidos (208, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odiag.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] K. Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Cien, ac.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] E, Ag.
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, Ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, ay.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Ojjak, Kiorais.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] Oye.
- oye_og__es-CL-LorenzoNeural__-12dB: [] Oye.
- oye_og__es-CL-LorenzoNeural__-20dB: [] Oye.
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Qué acto!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC.
- ey_og__es-CL-LorenzoNeural__-12dB: [hey] A. A.
- ey_og__es-CL-LorenzoNeural__-20dB: 
- oye_coma_og__es-CL-LorenzoNeural__-12dB: [oye] Oye, ay.
- oye_coma_og__es-CL-LorenzoNeural__-20dB: [oye] Oye, eh.
- oye_og_hora__es-CL-LorenzoNeural__0dB: [oye] Ogiak, Kioreis.
- oye_og_hora__es-CL-LorenzoNeural__-12dB: [oye] Hoy ya que oréis.
- oye_og_hora__es-CL-LorenzoNeural__-20dB: [oye] Hoy ya que oréis.

### base/hot_og+contexto / tolerante+vosk_og

Sin despertares falsos.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odiac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odiag.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odiag.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] K. Ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Cien, ac.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] E, Ag.
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Ing, Ag.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] Oye, act.
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, ay.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] Ojjak, Kiorais.
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] Ojag, que orais.
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Ojag, que hora es.
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] Hey, Ag, como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] Hey, act como va el bill.
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] Oye.
- oye_og__es-CL-LorenzoNeural__-12dB: [] Oye.
- oye_og__es-CL-LorenzoNeural__-20dB: [] Oye.
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Qué acto!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] Hey, Ad.
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] EY AC.

### small/hot_og+contexto / estricta

Despertares falsos:
- oye_oh__es-ES-AlvaroNeural: Oye og, que rico.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odeac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odieg.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odia.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Key, ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Sí, ad.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y, act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Y, ad.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] Ode, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] O Jack, ¿Qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] O Jag, que hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] ¡Hey! ¡Ack! ¡Cómo va el build!
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Oye!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hei, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Ey, act!

### small/hot_og+contexto / tolerante

Despertares falsos:
- oye_oh__es-ES-AlvaroNeural: Oye og, que rico.

Positivos perdidos (181, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odeac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odieg.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odia.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Key, ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Sí, ad.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y, act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Y, ad.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] Ode, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Oye!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hei, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Ey! ¡Abi!
- ey_og__es-CL-LorenzoNeural__-20dB: 
- oye_coma_og__es-CL-LorenzoNeural__-12dB: [oye] OJ Act.
- oye_coma_og__es-CL-LorenzoNeural__-20dB: [oye] ¡Oye! ¡Tá!
- oye_og_hora__es-CL-LorenzoNeural__0dB: [oye] Oye, ¿Qué hora es?
- oye_og_hora__es-CL-LorenzoNeural__-12dB: [oye] ¡Ojeac! ¿Qué hora es?
- oye_og_hora__es-CL-LorenzoNeural__-20dB: [oye] ¿Qué hora es?

### small/hot_og+contexto / tolerante+vosk_og

Despertares falsos:
- oye_oh__es-ES-AlvaroNeural: Oye og, que rico.

Positivos perdidos (234, primeros 25):
- oye_og__es-CL-CatalinaNeural__0dB: [oye] Odeac.
- oye_og__es-CL-CatalinaNeural__-12dB: [oye] Odieg.
- oye_og__es-CL-CatalinaNeural__-20dB: [oye] Odia.
- hey_og__es-CL-CatalinaNeural__0dB: [hey] Hey, ag.
- hey_og__es-CL-CatalinaNeural__-12dB: [hey] Key, ag.
- hey_og__es-CL-CatalinaNeural__-20dB: [hey] Sí, ad.
- ey_og__es-CL-CatalinaNeural__0dB: [hey] y, act
- ey_og__es-CL-CatalinaNeural__-12dB: [hey] Y, ad.
- ey_og__es-CL-CatalinaNeural__-20dB: 
- oye_coma_og__es-CL-CatalinaNeural__0dB: [oye] Ode, Ag.
- oye_coma_og__es-CL-CatalinaNeural__-12dB: [oye] Oye, ag.
- oye_coma_og__es-CL-CatalinaNeural__-20dB: [oye] Oye, haz.
- oye_og_hora__es-CL-CatalinaNeural__0dB: [oye] O Jack, ¿Qué hora es?
- oye_og_hora__es-CL-CatalinaNeural__-12dB: [oye] O Jag, que hora es?
- oye_og_hora__es-CL-CatalinaNeural__-20dB: [oye] Oye, ¿Qué hora es?
- hey_og_build__es-CL-CatalinaNeural__0dB: [hey] ¡Hey! ¡Ack! ¡Cómo va el build!
- hey_og_build__es-CL-CatalinaNeural__-12dB: [hey] ¡Hey, app, como va el build!
- hey_og_build__es-CL-CatalinaNeural__-20dB: 
- oye_og__es-CL-LorenzoNeural__0dB: [oye] ¡Oye ya!
- oye_og__es-CL-LorenzoNeural__-12dB: [] ¡Oye!
- oye_og__es-CL-LorenzoNeural__-20dB: [] ¿Puedes ver?
- hey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Hey, act!
- hey_og__es-CL-LorenzoNeural__-12dB: [hey] ¡Hei, Ad!
- hey_og__es-CL-LorenzoNeural__-20dB: 
- ey_og__es-CL-LorenzoNeural__0dB: [hey] ¡Ey, act!

## Conclusion (2026-12-07)

Ninguna config llega al piso pedido (75 % de aciertos con 0 despertares falsos). La mejor, small/hot_og+contexto con confirmacion tolerante, da 23 % y 1 falso. La confirmacion estricta da 0 % en todas.

- Whisper casi nunca escribe "og": "Hey, Ag", "Oh Jack", "Oye, haz", "Odyeac", o se lo come ("Oye, ¿que hora es?").
- Vosk nunca da "og" en positivos (solo "oye"/"hey"), y su gatillo deja pasar 193/234 (techo 82 %).
- Los valores por defecto NO cambian: la confirmacion sigue estricta, asi que el despertar por voz queda en la practica sin disparar.

Decision pendiente de Davis: otra palabra de despertar que Whisper si transcriba (de 2 o mas silabas, por ejemplo un nombre comun en español), o un modelo dedicado de deteccion de palabra clave entrenado con "og".
