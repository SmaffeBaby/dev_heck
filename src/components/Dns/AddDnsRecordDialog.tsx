import { GlassTabs } from '../liquid-glass/glass-tabs'
import { GlassDialog } from '../shared/GlassDialog'
import { GlassButton } from '../liquid-glass/glass-button'
import { useMutation } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { addDnsRecord } from '../../services/dns/dnsRecords'
import { dnsZone } from '../../types/shared/dns'
import {
  isNewRecordType, maxTtl, prepareDnsRecord, recordTabs, usesZoneImport, type NewRecordFields, type NewRecordType,
} from '../../utils/Dns/newRecord'

const valueLabels: Record<NewRecordType, string> = {
  A: 'IPv4-адрес',
  AAAA: 'IPv6-адрес',
  TXT: 'Текстовое значение',
  SRV: 'Целевой хост',
  CNAME: 'Целевой домен',
  MX: 'Почтовый сервер',
  CAA: 'Значение тега',
  HTTPS: 'Целевой хост',
  SVCB: 'Целевой хост',
}
const placeholders: Partial<Record<NewRecordType, string>> = {
  A: '192.0.2.10', AAAA: '2001:db8::1', SRV: 'sip.example.com',
  CNAME: 'example.com', MX: 'mail.example.com', CAA: 'letsencrypt.org', HTTPS: '.', SVCB: '.',
}

export function AddDnsRecordDialog({ domains, selectedDomain, selectedType, onAdded }: {
  domains: string[]
  selectedDomain: string
  selectedType: string
  onAdded: (type: NewRecordType) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [type, setType] = useState<NewRecordType>('A')
  const [manual, setManual] = useState(false)
  const [weight, setWeight] = useState('0')
  const [srvTarget, setSrvTarget] = useState('')
  const [error, setError] = useState('')
  const [downloaded, setDownloaded] = useState(false)
  const create = useMutation({
    mutationFn: (data: NewRecordFields) => addDnsRecord({ data }),
    onSuccess: result => {
      if (result.error) {
        setError(result.error)
      } else if (result.type) {
        dialog.current?.close()
        onAdded(result.type)
      }
    },
    onError: () => setError('Не удалось подтвердить создание записи. Обновите список перед повторной отправкой.'),
  })
  const binding = type === 'HTTPS' || type === 'SVCB'
  const exportRecord = usesZoneImport(type, weight) || (type === 'SRV' && srvTarget.trim() === '.')
  const busy = create.isPending

  function open() {
    form.current?.reset()
    setType(isNewRecordType(selectedType) ? selectedType : 'A')
    setManual(false)
    setWeight('0')
    setSrvTarget('')
    setError('')
    setDownloaded(false)
    create.reset()
    dialog.current?.showModal()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setDownloaded(false)
    const fields = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]))
    try {
      const record = prepareDnsRecord(fields)
      if (record.mode === 'api') {
        create.mutate(fields)
      } else {
        const url = URL.createObjectURL(new Blob([record.text], { type: 'text/plain;charset=utf-8' }))
        const link = document.createElement('a')
        link.href = url
        link.download = `${dnsZone}-${record.type.toLowerCase()}.zone`
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        setDownloaded(true)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Проверьте параметры записи.')
    }
  }

  return (
    <>
      <GlassButton material="tinted" size="sm" type="button" className="project-primary dns-add" onClick={open}>
        <Plus size={16} aria-hidden="true" /> Добавить запись
      </GlassButton>
      <GlassDialog ref={dialog} className="dns-dialog" aria-labelledby="dns-dialog-title"
        onCancel={event => { if (busy) event.preventDefault() }}>
        <header className="dns-dialog-heading">
          <h2 id="dns-dialog-title">Новая DNS-запись</h2>
          <GlassButton size="sm" type="button" className="dialog-close" aria-label="Закрыть" onClick={() => dialog.current?.close()} disabled={busy}>
            <X size={20} aria-hidden="true" />
          </GlassButton>
        </header>
        <form ref={form} onSubmit={submit} onChange={() => { setError(''); setDownloaded(false) }}>
          <fieldset className="dns-form-fields" disabled={busy}>
            <label>
              <span>Тип записи</span>
              <select name="type" value={type} onChange={event => {
                const value = event.target.value
                if (isNewRecordType(value)) setType(value)
                setWeight('0')
                setSrvTarget('')
              }}>
                {recordTabs.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
            <div className="dns-domain-field">
              <span id="dns-form-domain">Домен</span>
              <GlassTabs size="sm" className="app-segments dns-domain-mode" aria-label="Способ ввода домена"
                value={manual ? 'manual' : 'list'} onValueChange={value => setManual(value === 'manual')}
                options={[
                  { value: 'list', label: 'Выбрать из списка' },
                  { value: 'manual', label: 'Ввести вручную' },
                ]} />
              {manual ? (
                <input name="domain" aria-label="Имя хоста" placeholder={`Поддомен или ${dnsZone}`}
                  autoCapitalize="none" spellCheck={false} maxLength={254} />
              ) : (
                <select name="domain" aria-label="Домен записи"
                  defaultValue={domains.includes(selectedDomain) ? selectedDomain : dnsZone}>
                  {domains.map(domain => <option key={domain}>{domain}</option>)}
                </select>
              )}
            </div>
            <div className="dns-specific-fields" key={type}>
              {type === 'SRV' && (
                <div className="dns-form-grid">
                  <label><span>Служба</span><input name="service" placeholder="_sip" maxLength={63} required /></label>
                  <label><span>Протокол</span><select name="protocol"><option value="_TCP">TCP</option><option value="_UDP">UDP</option></select></label>
                </div>
              )}
              {type === 'CAA' && (
                <div className="dns-form-grid">
                  <label><span>Флаг</span><select name="flags"><option value="0">0 — обычный</option><option value="128">128 — критический</option></select></label>
                  <label><span>Тег</span><select name="tag"><option>issue</option><option>issuewild</option><option>iodef</option></select></label>
                </div>
              )}
              <label>
                <span>{valueLabels[type]}</span>
                {type === 'TXT' ? (
                  <textarea rows={3} name="value" spellCheck={false} required />
                ) : (
                  <input name="value" placeholder={placeholders[type]} defaultValue={binding ? '.' : ''}
                    autoCapitalize="none" spellCheck={false} required maxLength={type === 'CAA' ? undefined : 254}
                    onChange={type === 'SRV' ? event => setSrvTarget(event.target.value) : undefined} />
                )}
              </label>
              {(type === 'MX' || type === 'SRV' || binding) && (
                <div className="dns-form-grid">
                  <label>
                    <span>Приоритет</span>
                    <input type="number" name="priority" min={0} max={65535} defaultValue={binding ? 1 : 10} required />
                  </label>
                  {type === 'SRV' && (
                    <>
                      <label><span>Вес</span><input type="number" name="weight" min={0} max={65535} value={weight}
                        onChange={event => setWeight(event.target.value)} required /></label>
                      <label><span>Порт</span><input type="number" name="port" min={0} max={65535} required /></label>
                    </>
                  )}
                </div>
              )}
              {binding && (
                <label><span>SvcParams</span><input name="params" placeholder="alpn=h3,h2 port=443" spellCheck={false} /></label>
              )}
            </div>
            <label>
              <span>TTL, с</span>
              <input type="number" name="ttl" min={0} max={maxTtl} defaultValue={600} required />
            </label>
          </fieldset>
          {exportRecord && (
            <p className="dns-form-note">Загрузите файл в Timeweb Cloud через «DNS → Импорт и экспорт → Импортировать записи».</p>
          )}
          {error && <p className="dash-alert" role="alert">{error}</p>}
          {downloaded && <p className="dns-form-note" role="status">Файл .zone подготовлен для импорта в Timeweb Cloud.</p>}
          <div className="dns-dialog-actions">
            <GlassButton material="tinted" size="sm" type="submit" className="project-primary" disabled={busy}>
              {busy ? 'Добавляем…' : exportRecord ? 'Скачать .zone' : 'Добавить'}
            </GlassButton>
            <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={() => dialog.current?.close()} disabled={busy}>Закрыть</GlassButton>
          </div>
        </form>
      </GlassDialog>
    </>
  )
}
