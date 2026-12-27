import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'

if (!window.storage) {
  window.storage = {
    async get(key) {
      try { const val = localStorage.getItem(key); return val ? { key, value: val } : null; } catch { return null; }
    },
    async set(key, value) {
      try { localStorage.setItem(key, value); return { key, value }; } catch { return null; }
    },
    async delete(key) {
      try { localStorage.removeItem(key); return { key, deleted: true }; } catch { return null; }
    },
    async list(prefix = '') {
      try { const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix)); return { keys }; } catch { return { keys: [] }; }
    }
  };
}

// App-like install: the home-screen icon opens the same link (admin / teacher / parent) it was added from.
try{
  const mf={name:"יום הורים",short_name:"יום הורים",lang:"he",dir:"rtl",start_url:location.href,scope:location.origin+"/",display:"standalone",background_color:"#F1FAF6",theme_color:"#0B6E5B",
    icons:[{src:location.origin+"/icon-192.png",sizes:"192x192",type:"image/png"},{src:location.origin+"/icon-512.png",sizes:"512x512",type:"image/png",purpose:"any maskable"}]};
  const url=URL.createObjectURL(new Blob([JSON.stringify(mf)],{type:"application/manifest+json"}));
  const l=document.getElementById("pd-manifest"); if(l) l.href=url;
}catch(e){}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
)
