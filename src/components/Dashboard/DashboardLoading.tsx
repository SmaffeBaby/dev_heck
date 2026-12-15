import { Activity, FolderOpen, HardDrive, LoaderCircle, Server } from 'lucide-react'

const inventorySections = [
  { icon: Server, title: 'Виртуальные машины', detail: 'Доступность, нагрузка CPU и оперативная память' },
  { icon: HardDrive, title: 'Дисковые тома', detail: 'Общий объём и свободное место' },
  { icon: FolderOpen, title: 'Проекты и контейнеры', detail: 'Список проектов и сохранённые размеры' },
]

export function DashboardOverviewLoading() {
  return (
    <section className="dash-loading-overview" aria-labelledby="dash-loading-title">
      <div className="dash-loading-intro" role="status">
        <span className="dash-loading-orbit" aria-hidden="true"><Server size={23} strokeWidth={1.7} /></span>
        <h2 id="dash-loading-title">Загружаем обзор</h2>
      </div>
      <ul className="dash-loading-topics" aria-label="Данные в обзоре">
        {inventorySections.map(({ icon: Icon, title, detail }) => (
          <li key={title}>
            <span className="dash-loading-topic-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
            <div><strong>{title}</strong><p>{detail}</p></div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DashboardSectionLoading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="dash-loading-section" role="status">
      <span className="dash-loading-section-icon" aria-hidden="true"><LoaderCircle className="spin" size={21} /></span>
      <div><strong>{title}</strong><p>{detail}</p></div>
    </div>
  )
}

export function MachineHistoryLoading() {
  return (
    <section className="machine-history machine-charts-placeholder" aria-label="История нагрузки">
      <DashboardSectionLoading title="Загружаем историю нагрузки" detail="Сохранённые замеры CPU и оперативной памяти" />
      <div className="machine-grid dash-loading-charts" aria-hidden="true">
        <div className="machine-card dash-loading-chart"><Activity size={17} /><div /></div>
        <div className="machine-card dash-loading-chart"><Activity size={17} /><div /></div>
      </div>
    </section>
  )
}
