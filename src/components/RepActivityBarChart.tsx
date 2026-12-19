import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface RepActivityChartPoint {
  name: string;
  visits: number;
  orders: number;
  newShops: number;
  revenue: number;
}

export const RepActivityBarChart: React.FC<{ data: RepActivityChartPoint[] }> = ({ data }) => (
  <ResponsiveContainer width="100%" height="100%">
    <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
      <XAxis
        dataKey="name"
        tick={{ fontSize: 12, fill: '#52525b' }}
        axisLine={false}
        tickLine={false}
      />
      <YAxis
        allowDecimals={false}
        tick={{ fontSize: 12, fill: '#71717a' }}
        axisLine={false}
        tickLine={false}
      />
      <Tooltip
        contentStyle={{
          borderRadius: '12px',
          border: '1px solid #e4e4e7',
          fontSize: '12px',
        }}
      />
      <Bar dataKey="visits" name="Shop Visits" fill="#d97706" radius={[6, 6, 0, 0]} maxBarSize={32} />
      <Bar dataKey="orders" name="Orders Booked" fill="#15803d" radius={[6, 6, 0, 0]} maxBarSize={32} />
      <Bar dataKey="newShops" name="New Shops" fill="#7c3aed" radius={[6, 6, 0, 0]} maxBarSize={32} />
    </BarChart>
  </ResponsiveContainer>
);
