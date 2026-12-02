import React from 'react';

export const AmbientBackdrop: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0 select-none"
    >
      <div className="ambient-orb-blue absolute -top-36 -left-32 w-[38rem] h-[38rem] rounded-full" />
      <div className="ambient-orb-royal absolute top-[6%] -right-32 w-[42rem] h-[42rem] rounded-full" />
      <div className="ambient-orb-cyan absolute -bottom-40 left-[12%] w-[40rem] h-[40rem] rounded-full" />
      <div className="ambient-orb-cobalt absolute bottom-[10%] -right-24 w-[34rem] h-[34rem] rounded-full" />
      <div
        className="absolute inset-0 opacity-45"
        style={{
          background:
            'radial-gradient(ellipse 65% 42% at 50% 34%, rgba(56, 189, 248, 0.08) 0%, rgba(124, 58, 237, 0.07) 45%, transparent 78%)',
        }}
      />
    </div>
  );
};
