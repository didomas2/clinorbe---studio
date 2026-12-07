import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-6 bg-white border border-slate-200 rounded-xl">
      <div className="w-10 h-10 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] mb-3">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[#172B3A]">{title}</h3>
      <p className="text-xs text-[#64748B] mt-1 max-w-md leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
