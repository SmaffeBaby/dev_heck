# DevCheck

## Агент сбора метрик

Rust-агент запускается на Linux-ВМ. Он каждые 15 секунд обновляет CPU и RAM
через sysinfo, читает cgroups v2 работающих Docker-контейнеров и группирует их
по проектам. Axum предоставляет последний готовый замер по `GET /v1/metrics`.
DevCheck сохраняет минутную историю в Supabase через существующий API.

Сборка отдельного бинарника на Linux

```sh
cargo build --manifest-path backend/Cargo.toml --locked --release \
  --features metrics-agent --bin dev-check-metrics-agent
```

Для контейнерного образа

```sh
docker build --target metrics-agent -t dev-check-metrics-agent:local .
```

Параметры агента

| Переменная | Значение |
|---|---|
| `METRICS_AGENT_ENVIRONMENT` | `dev` либо `crm` |
| `METRICS_AGENT_TOKEN` | Уникальный секрет для авторизации запросов |
| `METRICS_AGENT_BIND` | По умолчанию `127.0.0.1:3012` |
| `METRICS_AGENT_PROJECT_ROOT` | По умолчанию `/home/devadmin/dev-projects` или `/home/magnat/magnat` |
| `METRICS_AGENT_DOCKER_SOCKET` | По умолчанию `/var/run/docker.sock` |

Агенту требуется доступ на чтение к проектным каталогам, `/proc`, `/sys/fs/cgroup`
и Docker Engine через Unix-сокет. Для контейнерного запуска нужны пространства
PID и cgroups хоста, сокет Docker и проектные каталоги по тем же абсолютным
путям, которые использует Docker.

Для подключения удалённой ВМ можно использовать HTTPS-прокси к локальному
порту агента или постоянное SSH-соединение с прямой переадресацией TCP.
В конфигурации backend (локально `.env.server-inventory.local`) укажите URL
полного эндпоинта `/v1/metrics` и соответствующий токен в переменных
`INVENTORY_DEV_METRICS_URL`, `INVENTORY_DEV_METRICS_TOKEN`,
`INVENTORY_CRM_METRICS_URL`, `INVENTORY_CRM_METRICS_TOKEN`.
Для SSH укажите `http://127.0.0.1:3012/v1/metrics` и установите
`INVENTORY_DEV_METRICS_SSH=true` или `INVENTORY_CRM_METRICS_SSH=true`.
Используются имеющиеся учётные данные SSH и проверка ключа ВМ.
HTTP также разрешён для loopback-тестов. При недоступном агенте DevCheck использует
существующий SSH-сбор. При отсутствии данных Docker у агента история контейнеров
также собирается через SSH.
