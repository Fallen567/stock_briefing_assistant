import { motion } from 'motion/react'

// Six illustrations, each drawn in the same ink on a 400 by 288 grid.
// Only the active desktop print is mounted. On phones each accompanies its text.
function Illustration({index}: {index:number}) {
  switch(index) {
    case 0:
      return <>
        <circle cx="200" cy="144" r="126" strokeDasharray="1 5" strokeWidth="5"/>
        <circle cx="200" cy="144" r="110" strokeOpacity=".28"/>
        {Array.from({length:49},(_,i)=>{
          const h=5+89*Math.pow(Math.sin(i*.21),2)*Math.sin(i*Math.PI/48)
          return <path key={i} className="print-bar" d={`M${8+i*8} ${144-h}v${2*h}`} strokeWidth="5" strokeLinecap="round" style={{animationDelay:-i*.12+'s'}}/>
        })}
      </>
    case 1:
      return <>
        <g transform="rotate(-8 150 120)">
          <path fill="#2a2548" d="M60 41h172a24 24 0 0 1 24 24v66a24 24 0 0 1-24 24H105l-44 34v-34a24 24 0 0 1-24-24V65a24 24 0 0 1 23-24Z"/>
          <text x="72" y="131" fill="currentColor" stroke="none" fontSize="96" fontWeight="700">?</text>
          <path d="M144 87h78m-78 21h53" strokeWidth="7"/>
        </g>
        <g transform="rotate(7 266 182)">
          <path fill="currentColor" d="M161 132h174a24 24 0 0 1 24 24v56a24 24 0 0 1-24 24v31l-42-31H161a24 24 0 0 1-24-24v-56a24 24 0 0 1 24-24Z"/>
          {[0,1,2].map(i=><circle key={i} className="print-dot" cx={208+i*40} cy="184" r="10" fill="#111119" style={{animationDelay:i*.2+'s'}}/>)}
        </g>
      </>
    case 2:
      return <>{[0,1,2,3].map(i=><g key={i} className="print-sheet" style={{animationDelay:-.3*i+'s'}}>
        <g transform={`translate(0 ${i*-40})`}>
          <path d="M32 204 200 138l168 66-168 66Z" fill="#201c36"/>
          <path d="M32 204 200 270l168-66" strokeWidth="6"/>
          {i===3 && <path d="M94 180l166 67m-114-88 166 67M110 234l166-66M177 208l49 19" strokeWidth="4"/>}
        </g>
      </g>)}</>
    case 3:
      return <>
        <defs><pattern id="cross-ink" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(30)"><path d="M2 0V7" strokeWidth="3"/></pattern></defs>
        <circle cx="148" cy="144" r="112" fill="url(#cross-ink)"/>
        <circle cx="252" cy="144" r="112" fill="url(#cross-ink)" transform="rotate(-60 252 144)"/>
        <path className="print-beam" d="M15 144h370" stroke="white" strokeWidth="5" strokeDasharray="25 120"/>
      </>
    case 4:
      return <g transform="rotate(-9 200 144)">
        {['\u2190','\u2191','\u2192'].map((key,i)=><g key={key} transform={`translate(${32+i*116} ${i===1?50:130})`}>
          <rect y="12" width="102" height="96" rx="18" fill="#504479"/>
          <rect width="102" height="96" rx="18" fill="#211d37"/>
          <text x="51" y="63" textAnchor="middle" fill="currentColor" stroke="none" fontSize="46" fontWeight="650">{key}</text>
        </g>)}
        <path className="print-cursor" fill="currentColor" stroke="#111119" strokeWidth="5" d="m227 117 13 107 26-28 27 43 20-14-27-42 36-9Z"/>
      </g>
    default:
      return <>
        <rect x="50" y="36" width="300" height="216" rx="23" strokeWidth="4"/>
        <path d="M50 79h300" />
        {[78,94,110].map(x=><circle key={x} cx={x} cy="58" r="3" fill="currentColor"/>)}
        <path d="M165 165v-24a35 35 0 0 1 70 0v24" strokeWidth="12"/>
        <rect x="137" y="151" width="126" height="75" rx="14" fill="currentColor"/>
        <path d="m177 188 15 14 31-31" stroke="#111119" strokeWidth="8" strokeLinecap="round"/>
      </>
  }
}

export function TourPrint({index,still}: {index:number;still:boolean}) {
  return <motion.svg aria-hidden viewBox="0 0 400 288" className="tour-print" fill="none" stroke="currentColor" strokeWidth="2"
    initial={still ? false : {opacity:0, scale:.9, y:18}}
    whileInView={{opacity:1,scale:1,y:0}} viewport={{once:true}} transition={{duration:still ? 0 : .32}}>
    <Illustration index={index}/>
  </motion.svg>
}
