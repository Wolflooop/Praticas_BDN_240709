# Congreso 2NEXT UTXJ

Línea de tiempo personal del **2.º Congreso Internacional NEXT UTXJ (2026)**. Es una página web que reúne, día por día, las actividades a las que asistí, con lo que aprendí en cada una.

[← Volver al README principal](../README.md)

---

## Ver la página en línea

- [Abrir la línea de tiempo del Congreso 2NEXT UTXJ](https://wolflooop.github.io/Praticas_BDN_240709/congreso/Congreso_2NEXT_UTXJ.html)

También puedes verla en tu computadora: descarga o clona el repositorio y abre `congreso/Congreso_2NEXT_UTXJ.html` en cualquier navegador. No necesita instalar nada.

---

## ¿Qué se hizo?

- Se creó una página web en un solo archivo HTML con el recorrido completo del congreso.
- Se organizó la agenda por día, con hora, título, ponente y lugar de cada actividad.
- Para cada actividad se redactaron tres notas personales: **Mi conclusión**, **Puntos de interés** y **Mi meta personal**.
- Se diseñó la página con una estética propia: portada animada, línea de tiempo y colores distintos por día.

## Contenido

| Dato | Detalle |
|---|---|
| Actividades registradas | 23 (21 conferencias y 2 talleres) |
| Días con actividades | 4 (lunes 23, miércoles 25, jueves 26 y viernes 27) |
| Martes 24 | Sin actividades: no me correspondía asistir |
| Sedes | Conferencias virtuales, Centro Cultural Xicotepec, Laboratorio de cómputo 1 - TI y Cancha techada de la UTXJ |

## Funciones de la página

- **Portada animada** con el título "Congreso 2NEXT UTXJ" y una ilustración de red neuronal.
- **Barra de navegación fija** para saltar a cada día y filtrar por *Todo*, *Conferencias* o *Talleres*.
- **Línea de tiempo** que se va llenando de color conforme avanzas en la página.
- **Notas editables**: el texto de cada nota se puede cambiar directamente en la página y se guarda en el navegador.
- **Botón "Restaurar textos"** para volver a las notas originales.
- **Modo claro y oscuro** según la configuración del dispositivo.
- **Diseño adaptable** a celular y versión lista para imprimir.

## Estructura

```
congreso/
├── Congreso_2NEXT_UTXJ.html
└── readme.md
```

## Tecnologías

HTML, CSS y JavaScript, todo en un solo archivo y sin librerías externas. Tipografías: Bricolage Grotesque e Instrument Sans, que se cargan desde internet; sin conexión se usan las del sistema.

## Notas

Las notas se guardan en el navegador (`localStorage`), por lo que son propias de cada equipo y navegador. Si cambias de navegador o borras los datos del sitio, se recuperan los textos originales.

---

**Rama:** `CongresoNEXT26`