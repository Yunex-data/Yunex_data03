# Yunex_data03 (база дополнений Yunex)

Своя база треков для приложения [Yunex](https://github.com/mlotov/yunex): **дополняет** существующие базы, а не заменяет их.

Если вы правообладатель трека и хотите чтобы его удалили из базы, [пишите сюда](https://yunex-data.github.io/)

| Источник в приложении | Репозиторий | Что там лежит |
|---|---|---|
| `legacy` | [Hazzz895/FckCensorData](https://github.com/Hazzz895/FckCensorData) | `list.json` — карта `id → url`, `README.md` — названия |
| `v2` | [fcensor-data/FkCensorData](https://github.com/fcensor-data/FkCensorData) | `list_v2.json` — карта замен с шаблонами URL, `README.md`, обложки и тексты |
| `own` (этот репозиторий) | `Yunex-data/Yunex_data03` | `index.json` + `catalog.json` + `tracks/` — свои дополнения |

> ⚠️ Не путайте с [Yunex-data/FkCensorData_02](https://github.com/Yunex-data/FkCensorData_02): там лежат аудиофайлы **для шаблонов v2** из `fcensor-data/FkCensorData` (файл назван целевым ID хранилища). В этот репозиторий файлы кладутся для **своей схемы Yunex** (имя файла — исходный ID трека в Яндекс Музыке, см. ниже).

## Куда грузить треки

Аудио добавляемого трека кладётся в **`tracks/<ID>`**, где `<ID>` — числовой ID трека в Яндекс Музыке (например `tracks/123456789`), без расширения; допустимо и с расширением — `tracks/<ID>.mp3`. Приложение обращается к файлу по raw-URL вида:

```
https://raw.githubusercontent.com/Yunex-data/Yunex_data03/refs/heads/main/tracks/<ID>
```

Для треков, которых **нет в Яндекс Музыке**, зарезервирован диапазон synthetic ID: `6000000` + ещё 8 цифр (всего 15 цифр, например `600000012345678`). Файл называется так же: `tracks/600000012345678`.

Ограничения GitHub: один файл — до 100 МБ, суммарный размер репозитория лучше держать под контролем (при тысячах треков подумайте о выносе аудио в Releases/внешнее хранилище — это потребует отдельной правки приложения).

## Как добавить трек (пошагово)

Единственный редактируемый файл данных — **`data/tracks.json`**. `index.json` и `catalog.json` генерируются и руками не правятся.

1. Загрузите аудиофайл в `tracks/<ID>` (через веб-интерфейс GitHub: *Add file → Upload files*, либо обычным `git add`).
2. Добавьте или обновите строку в `data/tracks.json`:

   Кандидат (ещё не проверен, приложение его не играет):

   ```json
   { "id": "123456789", "status": "pending_review", "sources": ["legacy", "v2"] }
   ```

   Проверенный трек (попадает в воспроизведение):

   ```json
   {
     "id": "123456789",
     "status": "verified",
     "sources": ["v2"],
     "title": "Название трека",
     "artists": "Артист",
     "durationMs": 213000,
     "provenance": {
       "basis": "artist_permission",
       "evidenceUrl": "https://example.com/разрешение-артиста",
       "verifiedAt": "2026-01-01"
     }
   }
   ```

   `sources` — в каких исходных базах трек уже есть (`legacy` и/или `v2`); список не может быть пустым.

3. Выполните `npm run build` — перегенерируются `index.json` и `catalog.json` (счётчики считаются автоматически; `verified` без файла в `tracks/` сборка отклоняет).
4. Закоммитьте всё одним коммитом: файл трека + `data/tracks.json` + `index.json` + `catalog.json` и отправьте в `main`. Проверка GitHub Actions (`validate`) на каждый push перепроверит схему и наличие файлов.

### Требования к проверенным трекам

- `title` / `artists` — непустые строки без управляющих символов, до 320 символов.
- `durationMs` — целое число миллисекунд длительности версии, файл которой вы кладёте.
- `provenance.basis` — одно из: `artist_permission`, `rightsholder_permission`, `permissive_license`, `public_domain`.
- `provenance.evidenceUrl` — публичный HTTPS-URL без query/fragment, подтверждающий основание (страница артиста/лейбла, лицензия).
- `provenance.verifiedAt` — дата проверки `ГГГГ-ММ-ДД`, не из будущего.

Публикуйте только то, на что у вас есть право распространять файл: репозитории с чужим аудио GitHub сносит по жалобам, а приложение этот источник отключает при ошибках загрузки.

## Импорт кандидатов из legacy и v2

```bash
npm run import   # скачивает list.json и list_v2.json, пишет data/tracks.json
npm run build    # перегенерирует index.json и catalog.json
```

Импортёр ставит пересечение баз первым (надёжнейшие кандидаты), существующие `verified` строки не трогает. Лимит приложения — 30 000 ID в индексе.

## Команды

| Команда | Что делает |
|---|---|
| `npm run import` | Обновить кандидатов из `legacy` + `v2` в `data/tracks.json` |
| `npm run build` | Собрать `index.json` + `catalog.json` из `data/tracks.json` |
| `npm run validate` | Проверить, что собранные файлы совпадают с `data/tracks.json` и все `verified` имеют файлы (CI) |

Версия базы (`VERSION` в `tools/build.mjs`) поднимается вручную при каждом релизе базы; она пишется в `index.json`/`catalog.json` и проверяется приложением по формату `X.Y.Z`.
