# SFMC HTML Processor

Sube imágenes a SFMC Content Builder y procesa el HTML de email automáticamente.

## Lo que hace

- ✅ Sube todas las imágenes del ZIP a SFMC Content Builder
- ✅ Reemplaza los src locales por las URLs de SFMC en el HTML
- ✅ Verifica y agrega el open tracking si falta
- ✅ Agrega el bloque de dirección (%%Member_Busname%%) si falta
- ✅ Genera el HTML listo para pegar en Content Builder

## Instalación

```bash
cd sfmc-processor
npm install
```

## Uso

```bash
npm start
```

Abrí el navegador en **http://localhost:3131**

## Credenciales SFMC

Necesitás una **Installed Package** en SFMC con permisos de:
- Assets (Read, Write)
- Documents and Images (Read, Write)

Creala en: Setup → Apps → Installed Packages → New

## Estructura del ZIP

El ZIP debe contener el HTML y las imágenes en el mismo nivel:
```
campaña.zip
├── index.html
├── global_payway-logo.png
├── global_logo_footer.png
├── 1.png
├── 2.png
└── ...
```
