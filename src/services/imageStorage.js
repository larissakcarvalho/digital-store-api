/**
 * Recebimento e armazenamento das imagens de produto.
 *
 * Uma imagem pode chegar de três jeitos: URL HTTPS externa, caminho de imagem já
 * salvo (ex.: /media/... ou imagem do frontend) ou conteúdo em base64
 * (com ou sem data URI). Só o base64 é gravado em disco, em uploads/, e
 * servido depois em /media pelo app. Atenção: em ambiente serverless
 * (Vercel) esse disco não é persistente; lá o caminho recomendado é URL
 * externa, como registra o README.
 *
 * Segurança: o tipo declarado nunca é confiado sozinho. O conteúdo é
 * conferido pela assinatura binária do formato (magic bytes) e precisa
 * bater com o tipo informado, para ninguém subir outro arquivo disfarçado
 * de imagem. Há limite de 2 MB por imagem e nome de arquivo aleatório
 * (UUID), que evita colisão e adivinhação de caminho.
 */
const fs = require('fs/promises')
const path = require('path')
const { randomUUID } = require('crypto')
const AppError = require('../utils/AppError')

const storageDirectory = path.resolve(__dirname, '..', '..', 'uploads')
const maxImageBytes = 2 * 1024 * 1024
// Assinatura inicial de cada formato aceito: é assim que o conteúdo prova
// ser mesmo PNG/JPEG/GIF/WebP, independentemente do nome ou do tipo dito.
const imageTypes = {
  'image/png': { extension: 'png', signature: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  'image/jpeg': { extension: 'jpg', signature: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  'image/gif': { extension: 'gif', signature: (buffer) => ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6)) },
  'image/webp': { extension: 'webp', signature: (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
}

/**
 * Descobre o formato real da imagem pela assinatura binária.
 * Retorna undefined se não for nenhum dos formatos aceitos.
 */
function inferImageType(buffer) {
  return Object.entries(imageTypes).find(([, definition]) => definition.signature(buffer))?.[0]
}

/**
 * Valida e decodifica o base64 recebido.
 *
 * A expressão regular rejeita texto que não seja base64 bem-formado antes de
 * decodificar, porque Buffer.from é tolerante demais e aceitaria lixo
 * silenciosamente. O tamanho é conferido já decodificado (1 byte a 2 MB).
 */
function decodeBase64(value) {
  const compact = value.replace(/\s/g, '')
  if (
    !compact
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(compact)
  ) {
    throw new AppError('O conteúdo da imagem não é um base64 válido.')
  }
  const buffer = Buffer.from(compact, 'base64')
  if (!buffer.length || buffer.length > maxImageBytes) {
    throw new AppError('A imagem deve ter tamanho entre 1 byte e 2 MB.')
  }
  return buffer
}

/**
 * Prepara as imagens de uma escrita de produto, gravando as novas em disco.
 *
 * Devolve as imagens já com path final e a lista de arquivos criados
 * (createdFiles): se a transação do banco falhar depois, o controller usa
 * essa lista para apagar os arquivos e não deixar órfãos em uploads/.
 * Imagens marcadas como deleted ou só com id passam intactas, pois são
 * instruções de atualização, não conteúdo novo. Caminho começando com "//"
 * é rejeitado para não virar URL externa disfarçada de caminho local.
 */
async function prepareImages(images) {
  if (!images) return { images, createdFiles: [] }
  const createdFiles = []

  try {
    const preparedImages = []
    for (const image of images) {
      if (image.deleted || image.content === undefined) {
        preparedImages.push(image)
        continue
      }

      if (image.content.startsWith('/')) {
        // Caminho local só no formato de arquivo de imagem conhecido:
        // barra "//" (URL externa disfarçada), "/\" e ".." (fuga de pasta)
        // e qualquer caminho interno que não seja imagem.
        if (!/^\/[A-Za-z0-9._/-]+\.(?:png|jpe?g|gif|webp|svg)$/i.test(image.content)
          || image.content.includes('..')) {
          throw new AppError('O caminho da imagem é inválido.')
        }
        preparedImages.push({ ...image, path: image.content })
        continue
      }

      let payload = image.content
      let declaredType = image.type
      const dataUri = image.content.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s)
      if (dataUri) {
        payload = dataUri[2]
        if (declaredType && declaredType !== dataUri[1]) {
          throw new AppError('O tipo da imagem não corresponde ao conteúdo enviado.')
        }
        declaredType = dataUri[1]
      } else {
        let url
        try {
          url = new URL(image.content)
        } catch {
          url = null
        }
        if (url) {
          // Só HTTPS e sem credenciais embutidas: http gera mixed content
          // na loja publicada e expõe a imagem a troca no caminho.
          if (url.protocol !== 'https:' || url.username || url.password || image.content.length > 2048) {
            throw new AppError('A URL da imagem deve usar HTTPS, sem credenciais.')
          }
          preparedImages.push({ ...image, path: image.content })
          continue
        }
      }

      const buffer = decodeBase64(payload)
      const detectedType = inferImageType(buffer)
      if (!detectedType || (declaredType && declaredType !== detectedType)) {
        throw new AppError('O conteúdo enviado não corresponde a uma imagem PNG, JPEG, GIF ou WebP válida.')
      }

      const fileName = `${randomUUID()}.${imageTypes[detectedType].extension}`
      const filePath = path.join(storageDirectory, fileName)
      await fs.mkdir(storageDirectory, { recursive: true })
      // flag 'wx' falha se o arquivo já existir: com nome UUID isso não deve
      // acontecer, e se acontecer é melhor errar do que sobrescrever imagem
      // de outro produto.
      await fs.writeFile(filePath, buffer, { flag: 'wx' })
      createdFiles.push(filePath)
      preparedImages.push({ ...image, path: `/media/${fileName}` })
    }
    return { images: preparedImages, createdFiles }
  } catch (error) {
    // Falhou no meio: apaga o que já tinha sido gravado nesta chamada para a
    // pasta não acumular arquivos que nenhum produto referencia.
    await Promise.all(createdFiles.map((filePath) => fs.unlink(filePath)))
    throw error
  }
}

/**
 * Apaga os arquivos criados por prepareImages quando a escrita é desfeita
 * (rollback da transação no controller).
 */
async function removePreparedImages(preparedImages) {
  await Promise.all(preparedImages.createdFiles.map(async (filePath) => {
    try {
      await fs.unlink(filePath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }))
}

/**
 * Apaga imagens já salvas a partir dos seus caminhos /media/...
 *
 * Só aceita o padrão exato de nome gerado aqui (UUID + extensão conhecida) e
 * usa apenas o nome do arquivo: caminho fora desse padrão é ignorado, para
 * esta função nunca apagar arquivo arbitrário do servidor.
 */
async function removeStoredImages(paths) {
  const filePaths = paths
    .filter((imagePath) => /^\/media\/[0-9a-f-]+\.(?:png|jpg|gif|webp)$/i.test(imagePath))
    .map((imagePath) => path.join(storageDirectory, path.basename(imagePath)))
  // Arquivo já ausente (ex.: disco efêmero serverless) não é erro: o
  // objetivo é ele não existir mais.
  await Promise.all(filePaths.map(async (filePath) => {
    try {
      await fs.unlink(filePath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }))
}

module.exports = { prepareImages, removePreparedImages, removeStoredImages }
