# Relatório Final de Auditoria de Animações

- Arquivos no repositório: **2870** (2852 `.ueanim`, 2 `.fbx`, 15 texturas PNG, 1 imagem de referência)
- Arquivos de animação analisados: **2852** (erros de leitura: 0)
- Modelos 3D encontrados: **3 malhas FBX** em 2 arquivos (ronin + katana + bainha); **nenhum com esqueleto/animação embutida**
- Rigs identificados: **6** conjuntos de ossos distintos em 2 famílias (UE4 Mannequin e UE5 Manny/Quinn)
- Animation Clips: **2852** (13,324,637 keyframes, 3306.0 s de movimento); com dedos: 2852; com osso de arma: 2767; com root motion: 1879
- Compatíveis com o rig-núcleo (53 ossos): **2852** (1212 direto + 1640 com dobra de coluna)
- **Efetivamente integradas no gameplay: 73** (todas retargetadas via offset de bind em T)

## Por pacote
- Freeflow (desarmado): 85 clips — Combate desarmado (socos/contra-golpes/finalizacoes) - incompatível com o arquétipo katana; mantido catalogado. Rig UE4 de 68 ossos compativel (retarget direto, pendente de integracao).
- Katana Sword_Animations/Sequence1: 578 clips — Clips nao usados: variantes RM duplicadas, aereos/salto, giro, rolamento, stop/start direcionais (48 direcoes). Compativeis, nao integrados por escopo.
- Katana Sword_Animations/Sequence2: 586 clips — Rig UE5 (163 ossos) com variacao do mesmo conjunto de combos; retarget requer dobra de coluna (spine_04/05). Duplica o conteudo ja integrado do Sequence1 - reservado para variacoes.
- Poses corretivas Manny/Quinn: 28 clips — Pose-assets de correcao (nao sao clipes de movimento).
- Katana_Animations/Sequence: 549 clips — Variante em rig com ossos Katana_weapon/sheath e reescalonada; duplica o conteudo funcional do Sequence1 (ja integrado) - nao duplicado.
- Katana_Animations/Sequence2: 548 clips — Rig UE5 (163 ossos). Duplica Sequence1 com variacao de estilo; retarget requer dobra de coluna. Reservado para variacoes futuras.
- Lança (Spear_Anims): 478 clips — Rig UE5 de 165 ossos: retarget requer dobrar spine_04/05 e neck_02 (mapeamento ja especificado). Falta modelo 3D de lança (nao existe no repositorio) -> pendente.

## Por categoria (classificação automática por nome/pasta/rig)
- CINEMATICA: 69
- COMBATE: 441
- DEFESA: 807
- LOCOMOCAO: 1276
- OUTROS: 80
- REACOES: 179

## Rigs
- UE4 Mannequin — 68 ossos, 85 clips, ossos de arma: -; exemplo: `FreeflowCombat_Anims/HeavyObjectThrow/AM_HeavyObjectThrow.ueanim`
- UE4 Mannequin — 70 ossos, 578 clips, ossos de arma: sword_holder, weapon_r; exemplo: `Katana_Anims/Sword_Animations/Content/Sword_Animations/Animations/Sequence1/06_Dodge/06_Do`
- UE5 Manny/Quinn (165 ossos) — 163 ossos, 586 clips, ossos de arma: interaction, sword_holder, weapon_l, weapon_r, weapon_r1; exemplo: `Katana_Anims/Sword_Animations/Content/Sword_Animations/Animations/Sequence2/06_Dodge/06_Do`
- UE5 Manny/Quinn (165 ossos) — 165 ossos, 576 clips, ossos de arma: Katana_sheath_01, Katana_sheath_02, Katana_weapon_01, Katana_weapon_02, interaction, weapon_l, weapon_r; exemplo: `Katana_Anims/Sword_Animations/Content/Katana_Animations/Demo/Mannequins/Rigs/Poses/Quinn/Q`
- UE4 Mannequin — 72 ossos, 549 clips, ossos de arma: Katana_sheath_01, Katana_sheath_02, Katana_weapon_01, Katana_weapon_02; exemplo: `Katana_Anims/Sword_Animations/Content/Katana_Animations/Animations/Sequence/10_Drink_Potio`
- UE5 Manny/Quinn (165 ossos) — 165 ossos, 478 clips, ossos de arma: Weapon_Actor_R, Weapon_Bow_L, Weapon_Holder, Weapon_R1, interaction, weapon_l, weapon_r; exemplo: `Spear_Anims/Spear_Animations/Content/Spear/Animation/Sequence/06_Dodge/06_Dodge_Combat_to_`

## Recursos a desenvolver
- Modelo 3D de lança (inexistente no repositório) e retarget UE5->núcleo para os clips da lança.
- Textura albedo real do ronin (o FBX só traz normal/roughness/metallic e cor de vértice = ID de parte); aplicado albedo PBR por parte.
- Pesos de skin pintados à mão (usado auto-skin por distância de cápsula) e ossos de twist/corretivos.
- Bake de IK de pés para eliminar escorregamento residual em movimentos com root motion.
## Retargeting (14.5)
- `ESPADASHIM.fbx` não possui esqueleto: foi gerado um rig UE-compatível (53 ossos + `weapon_r` + `sword_holder`), ajustado à T-pose, com skin por distância de cápsula (4 influências/vértice).
- Todos os 2852 clips compartilham o núcleo de 53 ossos do UE Mannequin. Como as rotações locais são absolutas, cada osso recebe um **offset de bind** (arco mais curto entre o eixo do osso do Mannequin e o eixo do osso do ronin, torção de referência = pose Manny). A pose de bind em T absorve o offset e as rotações originais são preservadas.
- Conversão de base: fonte (X esquerda, Y frente, Z cima; mão esquerda, det −1) → three.js, com conjugação de quaternions por reflexão. Quadril e root motion escalados pela razão de altura do quadril (0,99).
- Descoberto por análise de dados: `weapon_r` é filho de `hand_r` e coincide com `sword_holder` quando embainhada → o saque/guarda da katana vem da própria animação.

## Eventos de combate (14.6)
Para cada clip de ataque, janela de windup / hitbox ativa / impacto / fim / recuperação foi **derivada da velocidade real da ponta da lâmina** (FK no rig retargetado). A hitbox é o segmento da lâmina (osso `weapon_r`) varrido entre quadros contra a cápsula do adversário. Reações escolhidas pela direção relativa (F/B/L/R) e força (leve, forte, knockdown, morte). Execuções: os dois rigs rodam no mesmo relógio, com posicionamento calculado pelo root motion dos dois clips no instante do golpe.

## Testes executados (14.8) — Chromium headless, simulação determinística
- Simulação de 95 s de jogo: 37 clips distintos disparados, 5 abates em 3 ondas, parry, quebra de defesa, knockdown, morte, esquiva; **0 estados travados, 0 NaN, salto máximo de 0,08 m/frame** (corrida a 4,8 m/s).
- Inimigos atingem o jogador: reações `hit_F` / `hitL_F` corretas. Combos 1-4 (4 passos cada), onda, contra-ataque pós-parry funcionando.
- Execuções 1, 2 e 3 testadas: alvo ~1,0–1,1 m do executor no impacto; ambos retornam a estados válidos.
- QA numérico: loops sem seam (≤ 0,005 m), penetração máxima 2 cm, flutuação 3,6 cm corrigida (groundOffset).
- Desempenho: 3 personagens × 62 mil triângulos (~379 mil tris/frame); 20–60 fps em GL por software (SwiftShader), muito acima em GPU real. Assets inline: ~3,0 MB (1,9 MB gzip).
- Limitações conhecidas: pés ainda podem deslizar levemente em root motion longo (sem IK de pés); a lança e demais pacotes seguem apenas catalogados.
