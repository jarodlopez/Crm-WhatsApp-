'use client';

import { Download, FileSpreadsheet } from 'lucide-react';
import Papa from 'papaparse';
import { useState } from 'react';
import { errorText } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Checkbox, Field, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { toCsv } from '@/shared/csv';
import { normalize } from '@/shared/text';

const COLUMNS = [
  { key: 'name', label: 'Nombre', names: ['nombre', 'name', 'cliente', 'nombre completo', 'contacto'] },
  { key: 'phone', label: 'Teléfono', names: ['telefono', 'phone', 'celular', 'movil', 'whatsapp', 'numero'] },
  { key: 'email', label: 'Correo', names: ['correo', 'email', 'e-mail', 'mail', 'correo electronico'] },
  { key: 'city', label: 'Ciudad', names: ['ciudad', 'city', 'municipio'] },
  { key: 'interest', label: 'Interés', names: ['interes', 'interest', 'producto', 'servicio'] },
  { key: 'budget', label: 'Presupuesto', names: ['presupuesto', 'budget'] },
  { key: 'value', label: 'Valor', names: ['valor', 'value', 'monto'] },
  { key: 'tags', label: 'Etiquetas', names: ['etiquetas', 'tags'] },
  { key: 'consent', label: 'Consentimiento', names: ['consentimiento', 'consent', 'opt-in', 'optin'] },
] as const;

const BATCH = 200;

interface Result {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { api, tenant } = useWorkspace();
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [onDuplicate, setOnDuplicate] = useState('omitir');
  const [consentConfirmed, setConsent] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    setResult(null);
    if (picked.size > 5_000_000) {
      setError('El archivo pasa de 5 MB. Dividilo en partes');
      return;
    }
    Papa.parse<Record<string, string>>(picked, {
      header: true,
      skipEmptyLines: 'greedy',
      complete: ({ data, meta }) => {
        const headers = (meta.fields ?? []).filter(Boolean);
        if (data.length === 0 || headers.length === 0) {
          setError('El archivo no tiene filas. La primera línea debe llevar los nombres de las columnas');
          return;
        }
        setMap(
          Object.fromEntries(
            COLUMNS.map((c) => [c.key, headers.find((h) => (c.names as readonly string[]).includes(normalize(h))) ?? '']),
          ),
        );
        setFile({ name: picked.name, headers, rows: data });
      },
      error: () => setError('No pudimos leer el archivo. Guardalo como CSV y probá de nuevo'),
    });
  };

  const run = async () => {
    if (!file) return;
    const total: Result = { created: 0, updated: 0, skipped: 0, errors: [] };
    setError(null);
    setProgress(0);
    try {
      for (let i = 0; i < file.rows.length; i += BATCH) {
        const rows = file.rows.slice(i, i + BATCH).map((row) =>
          Object.fromEntries(COLUMNS.map((c) => [c.key, map[c.key] ? String(row[map[c.key]!] ?? '').trim() : ''])),
        );
        const r = await api.send<Result>('POST', 'leads/importar', { rows, onDuplicate, consentConfirmed });
        total.created += r.created;
        total.updated += r.updated;
        total.skipped += r.skipped;
        // Como se ve en Excel: la fila 1 es el encabezado.
        total.errors.push(...r.errors.map((e) => ({ ...e, row: e.row + i + 1 })));
        setProgress(Math.min(100, Math.round(((i + BATCH) / file.rows.length) * 100)));
        setResult({ ...total });
      }
    } catch (e) {
      setError(`${errorText(e)}. Lo ya importado quedó guardado; podés repetir el archivo sin crear duplicados`);
    } finally {
      setProgress(null);
      if (total.created + total.updated + total.skipped + total.errors.length > 0) setResult(total);
    }
  };

  const example = () => {
    const csv = toCsv(
      COLUMNS.map((c) => c.label),
      [['Ana Ejemplo', '+505 8800 0999', 'ana@correo.example', 'Managua', tenant.catalog[0]?.name ?? '', '', '35', '', 'sí']],
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'ejemplo-leads.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const ready = file !== null && (map.phone || map.email) && progress === null;

  return (
    <Dialog
      open
      onClose={onClose}
      title="Importar leads"
      description="Desde un archivo CSV. Excel y Google Sheets lo guardan con “Descargar como CSV”."
      size="lg"
      footer={
        result && progress === null ? (
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" disabled={!ready} loading={progress !== null} onClick={() => void run()}>
              {progress !== null ? `Importando ${progress} %` : file ? `Importar ${file.rows.length} filas` : 'Importar'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Notice tone="error">{error}</Notice>}
        {result && progress === null ? (
          <Notice tone={result.errors.length > 0 ? 'aviso' : 'ok'} title="Importación terminada">
            <p>
              {result.created} creados, {result.updated} actualizados, {result.skipped} omitidos, {result.errors.length} con error.
            </p>
            {result.errors.slice(0, 20).map((e, i) => (
              <p key={i} className="text-xs">
                Fila {e.row}: {e.message}
              </p>
            ))}
          </Notice>
        ) : (
          <>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-8 text-center hover:bg-hover">
              <FileSpreadsheet aria-hidden className="size-6 text-lime-text" />
              <span className="font-medium">{file ? file.name : 'Elegí un archivo CSV'}</span>
              <span className="text-xs text-ink-3">{file ? `${file.rows.length} filas` : 'Hasta 5 MB'}</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
            </label>
            {!file && (
              <Button size="sm" variant="ghost" icon={Download} onClick={example} className="self-center">
                Descargar ejemplo
              </Button>
            )}
            {file && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  {COLUMNS.map((c) => (
                    <Field key={c.key} label={c.label}>
                      {(p) => (
                        <Select {...p} placeholder="No importar" value={map[c.key] ?? ''} onChange={(e) => setMap({ ...map, [c.key]: e.target.value })} options={file.headers.map((h) => ({ value: h, label: h }))} />
                      )}
                    </Field>
                  ))}
                </div>
                {!map.phone && !map.email && <Notice tone="aviso">Elegí la columna del teléfono o del correo.</Notice>}
                <Field label="Si ya existe alguien con ese teléfono o correo">
                  {(p) => (
                    <Select {...p} value={onDuplicate} onChange={(e) => setOnDuplicate(e.target.value)} options={[{ value: 'omitir', label: 'Dejar la ficha como está' }, { value: 'actualizar', label: 'Completar los datos que le faltan' }]} />
                  )}
                </Field>
                <Checkbox
                  checked={consentConfirmed}
                  onChange={(e) => setConsent(e.target.checked)}
                  label="Tengo el permiso de quienes dicen “sí” en la columna Consentimiento"
                  hint="Sin esta confirmación entran como “sin confirmar” y no reciben campañas"
                />
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
