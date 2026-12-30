import { useMemo } from 'react'
import { Chart as ChartJS, LinearScale, LineElement, PointElement, Filler, Tooltip } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { valuationDistribution } from '../utils/valuationDistribution'

ChartJS.register(LinearScale, LineElement, PointElement, Filler, Tooltip)

function densityFill({ chart }) {
  const area = chart.chartArea
  if (!area) return 'transparent'
  const fill = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom)
  fill.addColorStop(0, '#1bc5b279')
  fill.addColorStop(1, '#1bc5b204')
  return fill
}

export default function SellerPriceDistribution({ comparables, money, copy, onSelect }) {
  const model = useMemo(() => valuationDistribution(comparables), [comparables])
  if (!model) return <p>{copy('noSpread')}</p>
  const { curve, offers, mean, sigma } = model
  const format = (index) => '№ ' + (index + 1) + ' · ' + money(offers[index].x)
  const data = {
    datasets: [
      {
        label: copy('offers'), data: offers, showLine: false, pointRadius: 4.5, pointHitRadius: 10,
        pointHoverRadius: 7, backgroundColor: '#cb620a', borderWidth: 2, borderColor: '#ffffff',
      },
      {
        label: copy('distribution'), data: curve, borderColor: '#008985', borderWidth: 2.5,
        backgroundColor: densityFill, fill: true, pointRadius: 0, pointHoverRadius: 0, pointHitRadius: 0,
      },
    ],
  }
  const options = {
    maintainAspectRatio: false,
    animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 950, easing: 'easeOutCubic' },
    layout: { padding: { top: 10, left: 7, right: 7 } },
    scales: {
      x: { type: 'linear', display: false, min: curve[0].x, max: curve.at(-1).x },
      y: { display: false, min: -0.07, max: 1.08 },
    },
    interaction: { intersect: true, mode: 'nearest' },
    onHover: (event, hits, chart) => { chart.canvas.style.cursor = hits[0]?.datasetIndex === 0 ? 'pointer' : '' },
    onClick: (_, hits) => { if (hits[0]?.datasetIndex === 0) onSelect(hits[0].index + 1) },
    plugins: {
      legend: { display: false },
      tooltip: {
        filter: (item) => item.datasetIndex === 0,
        displayColors: false,
        callbacks: { title: () => '', label: (item) => format(item.dataIndex) },
      },
    },
  }
  return (
    <div className="om-density">
      <div className="om-chart">
        <Line data={data} options={options} role="img" aria-label={copy('stats', { mean: money(mean), sigma: money(sigma) })} />
      </div>
      <div className="om-axis">
        <span>{money(curve[0].x)}</span><b>{money(mean)}</b><span>{money(curve.at(-1).x)}</span>
      </div>
      <p>{copy('stats', { mean: money(mean), sigma: money(sigma) })}</p>
      <p>{copy('densityNote')}</p>
    </div>
  )
}
