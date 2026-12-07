import React from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  PlayCircle,
  UserX,
  XCircle,
} from 'lucide-react';
import { APPOINTMENT_STATUS_LABELS } from '@/src/lib/locale';
import {
  AppointmentStatus,
  PatientRegistrationCompleteness,
  PatientStatus,
} from '@/src/types/models';

export function AppointmentStatusIndicator({ status }: { status: AppointmentStatus }) {
  const config: Record<
    AppointmentStatus,
    { textClass: string; bgClass: string; icon: React.ReactNode }
  > = {
    agendado: {
      textClass: 'text-slate-700',
      bgClass: 'bg-slate-100 border-slate-200',
      icon: <Clock className="w-3.5 h-3.5" />,
    },
    confirmado: {
      textClass: 'text-emerald-800',
      bgClass: 'bg-emerald-50 border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    },
    em_atendimento: {
      textClass: 'text-[#142D40]',
      bgClass: 'bg-sky-50 border-sky-200',
      icon: <PlayCircle className="w-3.5 h-3.5" />,
    },
    concluido: {
      textClass: 'text-[#24677D]',
      bgClass: 'bg-teal-50 border-teal-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    },
    cancelado: {
      textClass: 'text-red-800',
      bgClass: 'bg-red-50 border-red-200',
      icon: <XCircle className="w-3.5 h-3.5" />,
    },
    nao_compareceu: {
      textClass: 'text-amber-800',
      bgClass: 'bg-amber-50 border-amber-200',
      icon: <UserX className="w-3.5 h-3.5" />,
    },
  };

  const current = config[status] ?? {
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100 border-slate-200',
    icon: <CalendarClock className="w-3.5 h-3.5" />,
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap ${current.bgClass} ${current.textClass}`}
    >
      {current.icon}
      <span>{APPOINTMENT_STATUS_LABELS[status] ?? status}</span>
    </span>
  );
}

export function PatientStatusIndicator({ status }: { status: PatientStatus }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>Ativo</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-slate-200 bg-slate-100 text-slate-600 text-xs font-medium whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5" />
      <span>Inativo</span>
    </span>
  );
}

export function PatientCompletenessIndicator({
  completeness,
  showWhenComplete = false,
}: {
  completeness: PatientRegistrationCompleteness;
  showWhenComplete?: boolean;
}) {
  if (completeness === 'incomplete') {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-medium whitespace-nowrap"
        title="Cadastro incompleto (dados demográficos pendentes — distinto da situação ativo/inativo)"
      >
        <AlertCircle className="w-3 h-3 shrink-0" />
        <span>Cadastro incompleto</span>
      </span>
    );
  }
  if (!showWhenComplete) return null;
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-[#F4F7FA] text-[#24677D] text-[11px] font-medium whitespace-nowrap">
      <CheckCircle2 className="w-3 h-3 shrink-0" />
      <span>Cadastro completo</span>
    </span>
  );
}
