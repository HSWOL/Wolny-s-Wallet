import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LineChart, Line, PieChart, Pie, Cell, AreaChart, Area, Legend } from 'recharts';
import { ChartTip } from './ui';
import { colorFor, periodLabel, money } from '../util';

const rtl = () => document.dir === 'rtl';
const compact = (v) => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K' : String(Math.round(v)); };
const axisProps = (group) => ({ x: { dataKey: 'period', tickFormatter: (v) => periodLabel(v, group), reversed: rtl(), tickLine: false, axisLine: false, minTickGap: 12 }, y: { orientation: rtl() ? 'right' : 'left', tickFormatter: compact, tickLine: false, axisLine: false, width: 48 } });

export function BarsChart({ data, series, group = 'month', height = 260, stacked = false, onPeriod }) {
  const a = axisProps(group);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} onClick={onPeriod ? (e) => e && e.activeLabel && onPeriod(e.activeLabel) : undefined} style={onPeriod ? { cursor: 'pointer' } : undefined}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis {...a.x} /><YAxis {...a.y} />
        <Tooltip content={<ChartTip labelFormatter={(v) => periodLabel(v, group)} />} cursor={{ fill: 'var(--surface-2)' }} />
        {series.map((s) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={stacked ? 0 : [4, 4, 0, 0]} stackId={stacked ? 'a' : undefined} maxBarSize={36} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LinesChart({ data, series, group = 'month', height = 260, area = false, onPeriod }) {
  const a = axisProps(group);
  const C = area ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <C data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} onClick={onPeriod ? (e) => e && e.activeLabel && onPeriod(e.activeLabel) : undefined} style={onPeriod ? { cursor: 'pointer' } : undefined}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis {...a.x} /><YAxis {...a.y} />
        <Tooltip content={<ChartTip labelFormatter={(v) => periodLabel(v, group)} />} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s) => area
          ? <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={2} dot={false} />
          : <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} />)}
      </C>
    </ResponsiveContainer>
  );
}

export function Donut({ data, height = 240, onClick }) {
  // data: [{name, value, color}]
  const total = data.reduce((a, x) => a + x.value, 0);
  return (
    <div className="row wrap" style={{ alignItems: 'center' }}>
      <div style={{ width: 200, height, flexShrink: 0, margin: '0 auto' }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="92%" paddingAngle={1.5} stroke="none" animationDuration={500} onClick={(d) => onClick && onClick(d.payload)}>
              {data.map((d, i) => <Cell key={i} fill={colorFor(i, d.color)} style={{ cursor: onClick ? 'pointer' : 'default' }} />)}
            </Pie>
            <Tooltip content={<ChartTip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="col grow" style={{ gap: 6, minWidth: 180 }}>
        {data.map((d, i) => (
          <div key={i} className={`row small ${onClick ? 'clickable' : ''}`} onClick={() => onClick && onClick(d)} style={{ gap: 8 }}>
            <span className="dot" style={{ background: colorFor(i, d.color) }} />
            <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
            <span className="num muted">{total ? Math.round((d.value / total) * 100) : 0}%</span>
            <span className="num" style={{ minWidth: 90, textAlign: 'end' }}>{money(d.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
