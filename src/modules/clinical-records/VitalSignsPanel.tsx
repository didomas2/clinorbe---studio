import React, { useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Info, PlusCircle } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  VitalSignsInput,
  computeBmi,
  validateVitalSignsInput,
} from '@/src/domain/vitalSignsRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr, getNowLocalDateTimeInput } from '@/src/lib/date';
import { clinicService } from '@/src/services/clinicService';
import { Patient } from '@/src/types/models';

interface VitalSignsPanelProps {
  patient: Patient;
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

export function VitalSignsPanel({ patient }: VitalSignsPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  const [modalOpen, setModalOpen] = useState(false);
  const [professionalId, setProfessionalId] = useState('');
  const [measuredAt, setMeasuredAt] = useState('');
  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [respRate, setRespRate] = useState('');
  const [temperature, setTemperature] = useState('');
  const [spo2, setSpo2] = useState('');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [headCircumference, setHeadCircumference] = useState('');
  const [notes, setNotes] = useState('');
  const [outOfRangeConfirmed, setOutOfRangeConfirmed] = useState(false);
  const [outOfRangeNotes, setOutOfRangeNotes] = useState('');
  const [unusualList, setUnusualList] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const patientRecords = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.vitalSignsRecords
      .filter((r) => r.patientId === patient.id)
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
  }, [snapshot, patient.id]);

  const previewBmi = useMemo(() => {
    const w = parseOptionalNumber(weight);
    const h = parseOptionalNumber(height);
    if (w === undefined || h === undefined || Number.isNaN(w) || Number.isNaN(h)) {
      return undefined;
    }
    return computeBmi(w, h);
  }, [weight, height]);

  const openModal = () => {
    setProfessionalId(activeProfessional?.id ?? snapshot?.professionals[0]?.id ?? '');
    setMeasuredAt(getNowLocalDateTimeInput(timezone));
    setSystolic('');
    setDiastolic('');
    setHeartRate('');
    setRespRate('');
    setTemperature('');
    setSpo2('');
    setWeight('');
    setHeight('');
    setHeadCircumference('');
    setNotes('');
    setOutOfRangeConfirmed(false);
    setOutOfRangeNotes('');
    setUnusualList([]);
    setErrors({});
    setModalOpen(true);
  };

  if (!snapshot) return null;

  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const input: VitalSignsInput = {
      patientId: patient.id,
      professionalId,
      measuredAt,
      systolicMmHg: parseOptionalNumber(systolic),
      diastolicMmHg: parseOptionalNumber(diastolic),
      heartRateBpm: parseOptionalNumber(heartRate),
      respiratoryRateIrpm: parseOptionalNumber(respRate),
      temperatureC: parseOptionalNumber(temperature),
      oxygenSaturationPct: parseOptionalNumber(spo2),
      weightKg: parseOptionalNumber(weight),
      heightCm: parseOptionalNumber(height),
      headCircumferenceCm: parseOptionalNumber(headCircumference),
      outOfRangeConfirmed,
      outOfRangeNotes,
      notes,
    };

    const validation = validateVitalSignsInput(input);
    if (Object.keys(validation.errors).length > 0) {
      setErrors(validation.errors);
      setUnusualList([]);
      return;
    }

    if (validation.requiresOutOfRangeConfirmation) {
      setErrors({});
      setUnusualList(validation.unusualValues);
      return;
    }

    setSaving(true);
    const res = await clinicService.createVitalSignsRecord(input);
    setSaving(false);

    if (!res.ok) {
      if (res.requiresOutOfRangeConfirmation && res.unusualValues) {
        setUnusualList(res.unusualValues);
      } else {
        showToast({
          variant: 'error',
          title: 'Erro ao registrar aferição',
          description: res.error,
        });
      }
      return;
    }

    await refresh();
    setModalOpen(false);
    showToast({
      variant: 'success',
      title: 'Sinais vitais e antropometria registrados',
      description: 'Os valores foram gravados exatamente conforme informados no ambiente local.',
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Sinais Vitais e Antropometria (Prontuário Demonstrativo)
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Registro estruturado com cálculo exclusivo de IMC (kg/m²). Nenhum valor é alterado
            automaticamente e nenhum alerta diagnóstico é gerado nesta versão.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={openModal}
          icon={<PlusCircle className="w-4 h-4" />}
        >
          Registrar aferição
        </Button>
      </div>

      {patientRecords.length === 0 ? (
        <EmptyState
          icon={<Activity className="w-5 h-5" />}
          title="Nenhuma aferição registrada"
          description={`Ainda não há registros de sinais vitais ou medidas antropométricas para ${patient.fullName}.`}
          action={
            <Button variant="primary" size="sm" onClick={openModal}>
              Registrar primeira aferição
            </Button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4 whitespace-nowrap">Data / Hora</th>
                  <th className="py-3 px-4 whitespace-nowrap">PA (mmHg)</th>
                  <th className="py-3 px-4 whitespace-nowrap">FC (bpm)</th>
                  <th className="py-3 px-4 whitespace-nowrap">FR (irpm)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Temp (°C)</th>
                  <th className="py-3 px-4 whitespace-nowrap">SpO₂ (%)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Peso (kg)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Altura (cm)</th>
                  <th className="py-3 px-4 whitespace-nowrap">PC (cm)</th>
                  <th className="py-3 px-4 whitespace-nowrap">IMC (kg/m²)</th>
                  <th className="py-3 px-4">Profissional / Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {patientRecords.map((rec) => {
                  const prof = profMap.get(rec.professionalId);
                  const paLabel =
                    rec.systolicMmHg !== undefined && rec.diastolicMmHg !== undefined
                      ? `${rec.systolicMmHg}/${rec.diastolicMmHg}`
                      : rec.systolicMmHg !== undefined
                        ? `${rec.systolicMmHg}/—`
                        : rec.diastolicMmHg !== undefined
                          ? `—/${rec.diastolicMmHg}`
                          : '—';

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {formatDateTimePtBr(rec.measuredAt, timezone)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {paLabel}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.heartRateBpm ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.respiratoryRateIrpm ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.temperatureC !== undefined ? rec.temperatureC.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.oxygenSaturationPct !== undefined ? `${rec.oxygenSaturationPct}%` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.weightKg ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.heightCm ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                        {rec.headCircumferenceCm ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#142D40] whitespace-nowrap">
                        {rec.bmiKgM2 !== undefined ? rec.bmiKgM2.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-4 text-[#64748B] min-w-[200px] space-y-1">
                        <div className="text-[#172B3A] font-medium">
                          {prof?.name ?? 'Profissional'}
                        </div>
                        {rec.outOfRangeConfirmed && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>Valor incomum confirmado</span>
                          </div>
                        )}
                        {rec.outOfRangeNotes && (
                          <p className="text-[11px] text-amber-900">{rec.outOfRangeNotes}</p>
                        )}
                        {rec.notes && <p className="text-[11px] text-[#64748B]">{rec.notes}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar sinais vitais e antropometria"
        subtitle={`Paciente: ${patient.fullName} (${patient.internalCode}) · Dados exclusivamente fictícios`}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-start gap-2 text-xs text-[#64748B]">
            <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
            <span>
              Os números inseridos serão preservados exatamente como digitados. O sistema calcula
              apenas o IMC (kg/m²) e não emite interpretações clínicas nem diagnósticos.
            </span>
          </div>

          {errors.general && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {errors.general}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectField
              id="vs-prof"
              label="Profissional responsável"
              required
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              error={errors.professionalId}
            >
              <option value="">Selecione...</option>
              {snapshot.professionals.map((prof) => (
                <option key={prof.id} value={prof.id}>
                  {prof.name} ({prof.specialty})
                </option>
              ))}
            </SelectField>

            <InputField
              id="vs-measuredAt"
              label="Data e hora da aferição"
              type="datetime-local"
              required
              value={measuredAt}
              onChange={(e) => setMeasuredAt(e.target.value)}
              error={errors.measuredAt}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <InputField
              id="vs-systolic"
              label="PA sistólica (mmHg)"
              type="number"
              step="1"
              placeholder="Ex.: 120"
              value={systolic}
              onChange={(e) => {
                setSystolic(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.systolicMmHg}
            />
            <InputField
              id="vs-diastolic"
              label="PA diastólica (mmHg)"
              type="number"
              step="1"
              placeholder="Ex.: 80"
              value={diastolic}
              onChange={(e) => {
                setDiastolic(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.diastolicMmHg}
            />
            <InputField
              id="vs-hr"
              label="Freq. cardíaca (bpm)"
              type="number"
              step="1"
              placeholder="Ex.: 76"
              value={heartRate}
              onChange={(e) => {
                setHeartRate(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.heartRateBpm}
            />
            <InputField
              id="vs-rr"
              label="Freq. respiratória (irpm)"
              type="number"
              step="1"
              placeholder="Ex.: 18"
              value={respRate}
              onChange={(e) => {
                setRespRate(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.respiratoryRateIrpm}
            />
            <InputField
              id="vs-temp"
              label="Temperatura (°C)"
              type="number"
              step="0.1"
              placeholder="Ex.: 36.5"
              value={temperature}
              onChange={(e) => {
                setTemperature(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.temperatureC}
            />
            <InputField
              id="vs-spo2"
              label="Saturação O₂ (%)"
              type="number"
              step="1"
              placeholder="Ex.: 98"
              value={spo2}
              onChange={(e) => {
                setSpo2(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.oxygenSaturationPct}
            />
            <InputField
              id="vs-weight"
              label="Peso (kg)"
              type="number"
              step="0.1"
              placeholder="Ex.: 68.5"
              value={weight}
              onChange={(e) => {
                setWeight(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.weightKg}
            />
            <InputField
              id="vs-height"
              label="Altura / Comprimento (cm)"
              type="number"
              step="0.5"
              placeholder="Ex.: 170"
              value={height}
              onChange={(e) => {
                setHeight(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.heightCm}
            />
            <InputField
              id="vs-hc"
              label="Perímetro cefálico (cm)"
              type="number"
              step="0.5"
              placeholder="Opcional (pediatria)"
              value={headCircumference}
              onChange={(e) => {
                setHeadCircumference(e.target.value);
                setOutOfRangeConfirmed(false);
                setUnusualList([]);
              }}
              error={errors.headCircumferenceCm}
              hint="Opcional conforme faixa etária."
            />
          </div>

          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between text-xs">
            <span className="text-[#64748B]">IMC calculado automaticamente (Peso / Altura²):</span>
            <span className="font-mono tabular-nums font-semibold text-[#142D40]">
              {previewBmi !== undefined ? `${previewBmi.toFixed(1)} kg/m²` : '—'}
            </span>
          </div>

          {unusualList.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 space-y-3 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Valores numéricos incomuns identificados para conferência
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Os números abaixo encontram-se fora da faixa usual de referência e não serão
                    alterados pelo sistema: {unusualList.join(', ')}.
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={outOfRangeConfirmed}
                  onChange={(e) => setOutOfRangeConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#142D40]"
                />
                <span>
                  Confirmo explicitamente que estes valores incomuns foram aferidos e digitados
                  corretamente.
                </span>
              </label>

              <InputField
                id="vs-out-notes"
                label="Observação da conferência (opcional)"
                placeholder="Ex.: Aferição repetida em consultório..."
                value={outOfRangeNotes}
                onChange={(e) => setOutOfRangeNotes(e.target.value)}
              />
            </div>
          )}

          <TextareaField
            id="vs-notes"
            label="Observações descritivas da aferição (opcional)"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving
                ? 'Salvando...'
                : unusualList.length > 0 && !outOfRangeConfirmed
                  ? 'Confirmar e registrar'
                  : 'Salvar aferição'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
