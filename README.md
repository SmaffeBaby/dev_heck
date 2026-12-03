# dev_check

Стартовый проект на Node.js 24, TanStack Start, React, TypeScript, Tailwind CSS и Supabase с PostgreSQL 17.

## Запуск

На этой машине нужны Node.js 24.15+ в ветке 24, Docker Desktop и общий том `magnat-password_local-tls-data` для локального HTTPS.

```sh
npm ci
npm run docker:up
```

- [Сайт](https://192.168.10.162:3006/)
- [Проверка приложения и Supabase](https://192.168.10.162:3006/api/health)
- [Supabase Studio](http://127.0.0.1:56323/) с учётными данными `DASHBOARD_USERNAME` и `DASHBOARD_PASSWORD` из `.env.local`, который создаётся при первом запуске.
- [Почта Supabase](http://127.0.0.1:56324/) и API Supabase на `127.0.0.1:56321`. PostgreSQL доступен на порту `56322`.

Миграции проекта добавляйте в `supabase/migrations`. Первоначально схема `public`, пользователи Auth и объекты Storage пусты. Автоматический seed отключён.

При работающем Supabase команда `npm run dev` запускает Vite на [localhost:3000](http://localhost:3000/) с параметрами из `.env.local`. Для проверки типов используйте `npm run typecheck`, для просмотра логов Docker — `npm run docker:logs`.

Для остановки используйте `npm run docker:stop`, затем `npm run supabase:stop`. Supabase сохраняет локальную базу при остановке.
