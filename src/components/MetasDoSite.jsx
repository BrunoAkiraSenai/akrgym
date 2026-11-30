import { useEffect, useState } from 'react'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import { useUser } from '../context/UserContext'
import { CHAVE_METAS_CALCULADAS, lerMetasCalculadas } from '../utils/calculadoras'
import ConfirmModal from './ConfirmModal'

const lerGuardadas = () => {
  try { return lerMetasCalculadas(localStorage.getItem(CHAVE_METAS_CALCULADAS)) } catch { return null }
}
const esquecer = () => {
  try { localStorage.removeItem(CHAVE_METAS_CALCULADAS) } catch { /* Sem armazenamento, nada a apagar. */ }
}

// Quem calculou as metas na página pública confirma aqui antes de trocar as atuais.
export default function MetasDoSite({ onAplicadas }) {
  const user = useUser()
  const [novas, setNovas] = useState(lerGuardadas)
  const [atual, setAtual] = useState(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    if (!novas) return
    let ativo = true
    getDoc(doc(db, 'users', user.uid, 'config', 'data'))
      .then(snap => { if (ativo && snap.exists()) setAtual(snap.data()) })
      .catch(() => { /* Sem a configuração atual não há o que comparar; pergunta na próxima abertura. */ })
    return () => { ativo = false }
  }, [novas, user.uid])

  if (!novas || !atual) return null

  const fechar = () => { esquecer(); setNovas(null) }
  const aplicar = async () => {
    try {
      const alvo = doc(db, 'users', user.uid, 'config', 'data')
      // Relê na hora de gravar para não desfazer o que mudou com o aviso aberto.
      const snap = await getDoc(alvo)
      await setDoc(alvo, { ...snap.data(), metas: novas })
      fechar()
      onAplicadas?.()
    } catch {
      setErro(true)
    }
  }

  return (
    <ConfirmModal
      isOpen
      title="Usar as metas calculadas?"
      message={erro
        ? 'Não foi possível salvar. Verifique a conexão e confirme de novo.'
        : `Calculadas: ${novas.kcal} kcal, ${novas.proteinas} g de proteína, ${novas.carboidratos} g de carboidrato e ${novas.gorduras} g de gordura. Suas metas atuais: ${atual.metas?.kcal ?? '—'} kcal e ${atual.metas?.proteinas ?? '—'} g de proteína.`}
      onConfirm={aplicar}
      onCancel={fechar}
    />
  )
}
