import React from 'react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-6 w-full' }) => (
  <div className={`animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800 ${className}`} />
);

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6">
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="pb-card p-5 space-y-3">
          <SkeletonBlock className="h-4 w-28" />
          <SkeletonBlock className="h-8 w-36" />
          <SkeletonBlock className="h-3 w-20" />
        </div>
      ))}
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="pb-card p-6 space-y-4">
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="h-52 w-full" />
      </div>
      <div className="pb-card p-6 space-y-4">
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="h-52 w-full" />
      </div>
    </div>
  </div>
);
