# Prueba de usabilidad — Panel administrativo

**Versión:** 1.0 · **Fecha:** diciembre 2026 · **Duración por participante:** 50–60 min

---

## 1. Objetivo

Comprobar si las personas que operan un negocio pueden hacer las tareas del día a día en el panel **sin ayuda**, y encontrar dónde se confunden, se atascan o cometen errores.

Preguntas que la prueba debe responder:

1. ¿Se encuentra cada sección desde el menú lateral o con el buscador (Ctrl K)?
2. ¿Las tablas (filtros, orden, columnas, exportar a Excel) se entienden sin explicación?
3. ¿Los flujos clave —vender en Caja, registrar un pedido, crear un producto, mover inventario— se completan sin errores?
4. ¿La Configuración se entiende como un solo lugar para ajustar el negocio y la tienda?

## 2. Participantes

| Perfil | Cantidad | Descripción |
|---|---|---|
| Dueño / administrador | 2–3 | Usa todo el panel, configura el negocio y el equipo. |
| Cajero / vendedor | 2 | Usa Caja, Pedidos y Clientes. |
| Bodega / logística | 1–2 | Usa Inventario, Pedidos y Plano de carga. |

Total recomendado: **5 a 7 personas**. Con 5 se detecta la mayoría de los problemas graves.

## 3. Preparación (facilitador)

- [ ] Negocio de prueba con datos ficticios: 20+ productos, 3+ categorías, 10+ clientes, 15+ pedidos en distintos estados, existencias cargadas.
- [ ] Un usuario por perfil, con los permisos de ese perfil.
- [ ] Módulos activos: Caja, Inventario, Pedidos, Clientes (y Mesas/Cocina/Reservas si el negocio es restaurante).
- [ ] Navegador limpio (sin sesión iniciada), pantalla grabando y micrófono.
- [ ] Un celular con el panel abierto para la tarea móvil.
- [ ] Este documento impreso: hoja de observación (sección 7) y cuestionarios (secciones 8 y 9).

## 4. Guion de introducción (leer al participante)

> Gracias por venir. Hoy no te estamos evaluando a ti, sino al panel: si algo no sale, es un problema del sistema y nos ayuda mucho saberlo.
>
> Te daré unas tareas como si fueran situaciones de tu trabajo. Mientras las haces, **piensa en voz alta**: di qué buscas, qué esperas que pase y qué te sorprende.
>
> No puedo ayudarte durante las tareas, pero puedes decir «me rindo» cuando quieras y pasamos a la siguiente. ¿Tienes alguna pregunta antes de empezar?

## 5. Tareas

Para cada tarea anota: **éxito** (sin ayuda / con dificultad / fallo), **tiempo**, **errores** y **comentarios**. Al terminar cada tarea, haz la pregunta SEQ (sección 8).

Tiempo máximo por tarea: el indicado; al pasarlo, márcala como fallo y continúa.

### Bloque A — Entrada y orientación (todos los perfiles)

**T1. Iniciar sesión** · máx. 2 min
> «Entra al panel con el usuario y la contraseña que te di.»

- Éxito: llega al Dashboard.
- Observar: si entiende los mensajes de error al equivocarse; si encuentra el cambio de contraseña obligatorio cuando aplica.

**T2. Leer el Dashboard** · máx. 3 min
> «Quieres saber cuánto vendiste **en los últimos 30 días** y cuál fue el producto más vendido. Dímelo.»

- Éxito: cambia el período y da ambas respuestas correctas.
- Observar: si encuentra el selector de período; si entiende las variaciones (flechas / porcentajes).

**T3. Encontrar una sección sin el menú** · máx. 2 min
> «Sin usar el menú de la izquierda, llega a la pantalla donde se cambia el horario de atención del negocio.»

- Éxito: usa el buscador superior o Ctrl K y llega a Configuración › Negocio › Contacto y atención.
- Observar: si descubre el buscador por sí solo; qué palabras escribe.

### Bloque B — Catálogo e inventario (administrador, bodega)

**T4. Crear un producto** · máx. 5 min
> «Llegó un producto nuevo: *Aguacate Hass*, categoría *Frutas*, se vende por kilo a $8.500. Créalo para que aparezca en la tienda.»

- Éxito: el producto queda creado, activo y con precio.
- Observar: campos obligatorios que no se entienden; presentaciones; si nota el indicador de SEO.

**T5. Cambiar un precio** · máx. 2 min
> «El tomate subió. Ponle el nuevo precio de $4.200.»

- Éxito: precio actualizado.
- Observar: si usa la edición rápida de precio o abre el formulario completo; si encuentra el historial de precios.

**T6. Registrar una entrada de inventario** · máx. 4 min
> «Llegaron 50 kilos de papa. Regístralo en el inventario y luego revisa los últimos movimientos de ese producto.»

- Éxito: movimiento registrado y kárdex abierto.
- Observar: si distingue entrada/salida/ajuste; si encuentra el kárdex.

### Bloque C — Ventas y pedidos (administrador, cajero)

**T7. Vender en Caja** · máx. 4 min
> «Un cliente en el mostrador lleva 2 kilos de papa y 1 de cebolla. Paga con un billete de $50.000. Cóbrale.»

- Éxito: venta registrada con el cambio correcto.
- Observar: búsqueda de productos, cantidades por peso, cálculo de cambio.

**T8. Registrar un pedido por teléfono** · máx. 5 min
> «Te llama *María Gómez* (ya es cliente) y pide 3 kilos de naranja para entrega a domicilio. Registra el pedido.»

- Éxito: pedido creado, asociado a la clienta, con entrega a domicilio.
- Observar: si encuentra a la clienta; qué hace si no la encuentra.

**T9. Encontrar pedidos en una tabla** · máx. 4 min
> «Muéstrame solo los pedidos **pendientes de esta semana**, ordenados del más caro al más barato, y descárgalos a Excel.»

- Éxito: filtra, ordena y exporta.
- Observar: filtros por columna, orden al hacer clic en el encabezado, botón de exportar.

**T10. Ajustar la tabla a tu gusto** · máx. 3 min
> «En la tabla de clientes no te interesa ver la dirección, pero sí el teléfono. Déjala así.»

- Éxito: oculta/muestra columnas con el selector de columnas.
- Observar: si lo descubre; si al volver a la página la tabla conserva el ajuste y la persona lo espera.

**T11. Actualizar un pedido** · máx. 3 min
> «El pedido de *Carlos Pérez* ya se entregó. Márcalo así.»

- Éxito: estado cambiado a entregado.
- Observar: si usa la acción por fila, la selección múltiple o el detalle del pedido.

### Bloque D — Equipo y configuración (administrador)

**T12. Dar acceso a un empleado** · máx. 5 min
> «Entró *Laura* como cajera. Crea su usuario de modo que pueda usar la Caja pero **no** pueda ver Usuarios ni Configuración.»

- Éxito: usuario creado con permisos correctos.
- Observar: comprensión de la consola de permisos.

**T13. Cambiar el aspecto de la tienda** · máx. 4 min
> «Quieres que los botones de tu tienda en línea sean de color verde. Hazlo y mira cómo queda antes de guardar.»

- Éxito: cambia el color en Configuración › Diseño › Apariencia y usa la vista previa.
- Observar: si confunde «Configuración» con «Páginas y secciones».

**T14. Crear una oferta** · máx. 4 min
> «Haz una oferta: el mango a $5.000 hasta el domingo.»

- Éxito: oferta creada con fecha de fin.

### Bloque E — Uso diario (todos)

**T15. Revisar notificaciones** · máx. 2 min
> «¿Tienes avisos sin leer? Ábrelos y márcalos como leídos.»

**T16. Personalizar el panel** · máx. 3 min
> «Cambia el panel a modo oscuro y quita del menú lateral una sección que no uses.»

- Observar: si encuentra el botón de tema y las preferencias del menú.

**T17. Desde el celular** · máx. 4 min
> «Desde este celular, busca el pedido de María Gómez y dime su estado.»

- Éxito: abre el menú móvil, llega a Pedidos y lee el estado.
- Observar: tamaño de botones, tablas en pantalla pequeña, desplazamiento horizontal.

### Asignación de tareas por perfil

| Perfil | Tareas |
|---|---|
| Administrador | T1–T16 (T17 si sobra tiempo) |
| Cajero | T1–T3, T7–T11, T15–T17 |
| Bodega | T1–T3, T5, T6, T9–T11, T15–T17 |

## 6. Métricas

| Métrica | Cómo se mide | Meta |
|---|---|---|
| Tasa de éxito | Tareas completadas sin ayuda / tareas intentadas | ≥ 80 % |
| Tiempo por tarea | Cronómetro desde que termina la consigna | Bajo el máximo indicado |
| Errores | Clics en un lugar equivocado, datos mal guardados | ≤ 1 por tarea |
| Facilidad por tarea (SEQ) | Pregunta de la sección 8 | Promedio ≥ 5,5 / 7 |
| Satisfacción global (SUS) | Cuestionario de la sección 9 | ≥ 68 (aceptable) · ≥ 80 (bueno) |

## 7. Hoja de observación

Participante: ______ · Perfil: ______ · Fecha: ______ · Dispositivo: ______

| Tarea | Éxito (✔ / ~ / ✘) | Tiempo | Errores | SEQ (1–7) | Observaciones / citas textuales |
|---|---|---|---|---|---|
| T1 | | | | | |
| T2 | | | | | |
| T3 | | | | | |
| T4 | | | | | |
| T5 | | | | | |
| T6 | | | | | |
| T7 | | | | | |
| T8 | | | | | |
| T9 | | | | | |
| T10 | | | | | |
| T11 | | | | | |
| T12 | | | | | |
| T13 | | | | | |
| T14 | | | | | |
| T15 | | | | | |
| T16 | | | | | |
| T17 | | | | | |

✔ sin ayuda · ~ con dificultad o rodeos · ✘ no lo logró o se rindió

## 8. Pregunta después de cada tarea (SEQ)

> «En general, ¿qué tan fácil o difícil fue esta tarea?»

1 Muy difícil · 2 · 3 · 4 · 5 · 6 · 7 Muy fácil

Si responde 4 o menos, pregunta: «¿Qué fue lo más difícil?»

## 9. Cuestionario final (SUS)

Marca de 1 (totalmente en desacuerdo) a 5 (totalmente de acuerdo).

| # | Afirmación | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| 1 | Creo que me gustaría usar este panel con frecuencia. | | | | | |
| 2 | El panel me pareció innecesariamente complicado. | | | | | |
| 3 | El panel me pareció fácil de usar. | | | | | |
| 4 | Creo que necesitaría ayuda de alguien técnico para poder usarlo. | | | | | |
| 5 | Las funciones del panel están bien integradas. | | | | | |
| 6 | Encontré demasiadas inconsistencias en el panel. | | | | | |
| 7 | Imagino que la mayoría de personas aprendería a usarlo muy rápido. | | | | | |
| 8 | El panel me pareció muy engorroso de usar. | | | | | |
| 9 | Me sentí con confianza al usar el panel. | | | | | |
| 10 | Tuve que aprender muchas cosas antes de poder manejarlo. | | | | | |

**Cálculo:** en las preguntas impares resta 1 a la respuesta; en las pares resta la respuesta a 5. Suma los diez resultados y multiplica por 2,5. El puntaje va de 0 a 100.

## 10. Entrevista de cierre (5 min)

1. ¿Qué fue lo más fácil de todo lo que hiciste?
2. ¿Qué fue lo más frustrante?
3. ¿Hubo algo que buscaste y no encontraste donde lo esperabas?
4. Si pudieras cambiar una sola cosa del panel, ¿cuál sería?
5. ¿Usarías este panel en tu negocio todos los días? ¿Por qué?

## 11. Informe de resultados

Para cada problema encontrado, registra:

| # | Problema | Tarea | Participantes afectados | Gravedad | Recomendación |
|---|---|---|---|---|---|
| 1 | | | _ / _ | | |

**Escala de gravedad**

- **4 — Bloqueante:** impide terminar la tarea.
- **3 — Grave:** la termina con mucha dificultad o con un error en los datos.
- **2 — Moderado:** causa demora o duda, pero la termina.
- **1 — Cosmético:** molestia menor, sin efecto en el resultado.

Prioriza corregir primero los problemas de gravedad 3–4 que afecten a 2 o más participantes.
