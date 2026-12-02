/**
 * Lesson 六C — 有商务座吗 (unit 6, lesson C).
 *
 * Source: workbook pages 13 and 14.
 */

import type { LessonMeta } from '../../../types';

export const lessonC: LessonMeta = {
  id: 'C',
  letter: 'C',
  title: '有商务座吗',
  canDo: '能询问交通出行的情况，回答关于交通出行的有一定复杂度的问题。',
  canDoIntro: '你已经学完了六C！本课的学习目标是：',
  tasks: [
    {
      id: 'tblt-hsk4.u06.C.t1',
      number: '➊',
      type: 'listening',
      sourcePage: 13,
      instructions: '听录音，选择最合适的图片：',
      body: [
        {
          kind: 'pictureSet',
          id: 'ps1',
          items: [
            { letter: 'A', label: '乘客正在乘坐高铁', image: 'tblt-hsk4/u06/c1-a.jpg' },
            { letter: 'B', label: '乘客用护照通过检票口', image: 'tblt-hsk4/u06/c1-b.jpg' },
            {
              letter: 'C',
              label: '乘务员要旅客出示身份证',
              image: 'tblt-hsk4/u06/c1-c.jpg',
            },
            {
              letter: 'D',
              label: '西安去南京，需要在郑州换乘',
              image: 'tblt-hsk4/u06/c1-d.jpg',
            },
      ],
        },
        { kind: 'numberedBlanks', ids: ['b1', 'b2', 'b3', 'b4'] },
      ],
      blanks: {
        // Transcripts are the booklet's, one per recording; the speaker is the voice
        // heard (广播 for the announcement, otherwise 女/男 as the booklet marks them).
        b1: {
          id: 'b1',
          kind: 'given',
          answer: 'A',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➊ ① 下一站，无锡站.mp3',
              transcript: [
                { speaker: '广播', text: '各位乘客，您好。欢迎您乘坐和谐号动车组列车。下一站，无锡站。' },
              ],
            },
          ],
        },
        b2: {
          id: 'b2',
          kind: 'choose',
          answer: 'C',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➊ ②.mp3',
              transcript: [
                { speaker: '女', text: '不好意思，需要补一张去杭州的票。' },
                { speaker: '男', text: '到杭州站是吗？身份证看一下。' },
              ],
            },
          ],
        },
        b3: {
          id: 'b3',
          kind: 'choose',
          answer: 'B',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➊ ③.mp3',
              transcript: [
                { speaker: '男', text: '你好，用护照进站可以吗？' },
                { speaker: '女', text: '可以。你到中间那台闸机口，可以刷护照。' },
              ],
            },
          ],
        },
        b4: {
          id: 'b4',
          kind: 'choose',
          answer: 'D',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➊ ④.mp3',
              transcript: [
                { speaker: '男1', text: '你好，我从西安过来的，现在要换乘去南京，应该怎么走啊？' },
                { speaker: '男2', text: '南京吗？几点的？' },
                { speaker: '男1', text: '2:45的。' },
                { speaker: '男2', text: '去5A。' },
                { speaker: '男1', text: '好的，谢谢啊。' },
              ],
            },
          ],
        },
      },
      answerKeyRaw: '② C; ③ B; ④ D。',
    },
    {
      id: 'tblt-hsk4.u06.C.t2',
      number: '➋',
      type: 'listening',
      sourcePage: 13,
      instructions: '听录音，选择最合适的图片：',
      body: [
        {
          kind: 'pictureSet',
          id: 'ps1',
          items: [
            { letter: 'A', label: '拿出“支付宝”付款码', image: 'tblt-hsk4/u06/c2-a-v2.jpg' },
            { letter: 'B', label: '用现金支付', image: 'tblt-hsk4/u06/c2-b-v2.jpg' },
            { letter: 'C', label: '拿出“微信支付”付款码', image: 'tblt-hsk4/u06/c2-c-v2.jpg' },
            { letter: 'D', label: '刷信用卡', image: 'tblt-hsk4/u06/c2-d-v2.jpg' },
      ],
        },
        { kind: 'numberedBlanks', ids: ['b1', 'b2', 'b3', 'b4'] },
      ],
      blanks: {
        // The booklet prints each of these as one run-on paragraph with the speakers
        // embedded; the transcript splits it back into turns, which is how the same
        // booklet prints its other conversations.
        b1: {
          id: 'b1',
          kind: 'given',
          answer: 'A',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➋ ①.mp3',
              transcript: [
                { speaker: '女', text: '你好，一共是47元。' },
                { speaker: '男', text: '支付宝可以吗？' },
                { speaker: '女', text: '可以，我扫你付款码。' },
                { speaker: 'POS', text: '支付到账47元。' },
              ],
            },
          ],
        },
        b2: {
          id: 'b2',
          kind: 'choose',
          answer: 'C',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➋ ②.mp3',
              transcript: [
                { speaker: '女1', text: '女士，您的美式好了。' },
                { speaker: '女2', text: '啊，谢谢。微信支付可以吗？' },
                { speaker: '女1', text: '嗯，我扫你支付码。' },
              ],
            },
          ],
        },
        b3: {
          id: 'b3',
          kind: 'choose',
          answer: 'B',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➋ ③.mp3',
              transcript: [
                { speaker: '男1', text: '来两个煎饼。' },
                { speaker: '男2', text: '好。5块。' },
                { speaker: '男1', text: '给你10块。' },
                { speaker: '男2', text: '嗯，给你找5块。' },
              ],
            },
          ],
        },
        b4: {
          id: 'b4',
          kind: 'choose',
          answer: 'D',
          optionSet: 'ps1',
          audio: [
            {
              key: 'tblt-hsk4/u06/六C ➋ ④.mp3',
              transcript: [
                { speaker: '男', text: '你好，这边可以刷信用卡吗？' },
                { speaker: '女', text: '可以，请用这边自助收银。' },
              ],
            },
          ],
        },
      },
      answerKeyRaw: '② C; ③ B; ④ D。',
    },
    {
      id: 'tblt-hsk4.u06.C.t3',
      number: '➌',
      type: 'listening',
      sourcePage: 13,
      instructions:
        '听听一段在高铁扬州东站的一位旅客和售票窗口工作人员的对话。听的时候请注意：',
      // The recording ➍ shows the transcript of.
      //
      // The transcript is that printed dialogue, with ➍'s blanks filled in from their
      // bank (`要不`, `我看一下`, `等一下`, `那就`) and the workbook's brackets around them
      // dropped — so the student reading along hears the words the speakers actually
      // say rather than the four the exercise removes. The workbook prints the two
      // stage directions (（拿出护照）, （"哔"的一声…）) inside the same dialogue, and they
      // are kept: this is the page ➍ prints, not a re-transcription of the audio.
      audio: [
        {
          key: 'tblt-hsk4/u06/六C ➌.mp3',
          transcript: [
            { speaker: '乘客', text: '你好，买一张去上海的商务票。' },
            { speaker: '售票员', text: '今天的吗？' },
            { speaker: '乘客', text: '今天，尽快的。' },
            {
              speaker: '售票员',
              text:
                '最近到上海的是下午2点29的。但是这班车没有商务座，只有一等座。' +
                '下一班2点56的这班车有商务座。',
            },
            { speaker: '乘客', text: '可以。那2点56的。' },
            {
              speaker: '售票员',
              text:
                '2点56的，好的……你要不买那个吧，买3点13的吧，这班车快一点，' +
                '比那一趟2点56的车早一点到。',
            },
            { speaker: '乘客', text: '价格一样吗？' },
            {
              speaker: '售票员',
              text:
                '价格啊，我看一下啊……2点56商务座503。等一下我看看这趟车，还有没有商务座……' +
                '没有商务座了，3点13的没有商务座了。那就2点56的这班车，可以有商务座。',
            },
            { speaker: '乘客', text: '行。' },
            {
              speaker: '售票员',
              text: '好的。那就给你买今天下午2点56这一班，扬州东站到上海站的，一张商务座，票价503，行吗？',
            },
            { speaker: '乘客', text: '行。' },
            { speaker: '售票员', text: '身份证。' },
            { speaker: '乘客', text: '（拿出护照）这是我护照……支付宝可以吗？' },
            { speaker: '售票员', text: '好，我扫你付款码。（“哔”的一声，付款完成。工作人员给票。）' },
            { speaker: '乘客', text: '好，谢谢。' },
          ],
        },
      ],
      body: [
        {
          kind: 'passage',
          text:
            '① 乘客想买什么样的票？{{b1}}\n\n' +
            '② 售票员一开始给出了什么建议？{{b2}}\n\n' +
            '③ 最后乘客买了几点的票？{{b3}}',
        },
      ],
      blanks: {
        // Self-check, not free text: the key prints model sentences rather than exact strings,
        // so there is nothing a text field could be marked against. Each question gets a
        // Check answer / Hide answer control that reveals the model sentence, and checking all
        // three records the task's completion (there is no submit). No scoring either way.
        b1: { id: 'b1', kind: 'selfCheck', answer: '乘客想买今天、尽快的去上海的商务座票。' },
        b2: { id: 'b2', kind: 'selfCheck', answer: '售票员建议买3:13的快一点的票。' },
        b3: { id: 'b3', kind: 'selfCheck', answer: '最后乘客买了2:56的票。' },
      },
      answerKeyRaw:
        '乘客想买今天、尽快的去上海的商务座票。售票员建议买3:13的快一点的票。最后乘客买了2:56的票。',
    },
    {
      id: 'tblt-hsk4.u06.C.t4',
      number: '➍',
      type: 'conversation',
      sourcePage: 14,
      instructions: '看着对话文本再听一遍 ➌ 的录音，在（　）里填写需要的词语。',
      audio: [{ key: 'tblt-hsk4/u06/六C ➌.mp3' }],
      body: [
        {
          kind: 'dialogue',
          id: 't4-dialogue',
          lines: [
            { speaker: '乘客', text: '你好，买一张去上海的商务票。' },
            { speaker: '售票员', text: '今天的吗？' },
            { speaker: '乘客', text: '今天，尽快的。' },
            {
              speaker: '售票员',
              text:
                '最近到上海的是下午2点29的。但是这班车没有商务座，只有一等座。' +
                '下一班2点56的这班车有商务座。',
            },
            { speaker: '乘客', text: '可以。（{{b1}}）2点56的。' },
            {
              speaker: '售票员',
              text:
                '2点56的，好的……你（{{b2}}）买那个吧，买3点13的吧，' +
                '这班车快一点，比那一趟2点56的车早一点到。',
            },
            { speaker: '乘客', text: '价格一样吗？' },
            {
              speaker: '售票员',
              text:
                '价格啊，（{{b3}}）啊……2点56商务座503。（{{b4}}）我看看这趟车，' +
                '还有没有商务座……没有商务座了，3点13的没有商务座了。' +
                '那就2点56的这班车，可以有商务座。',
            },
            { speaker: '乘客', text: '行。' },
            {
              speaker: '售票员',
              text:
                '好的。（{{b5}}）给你买今天下午2点56这一班，扬州东站到上海站的，' +
                '一张商务座，票价503，行吗？',
            },
            { speaker: '乘客', text: '行。' },
            { speaker: '售票员', text: '身份证。' },
            { speaker: '乘客', text: '（拿出护照）这是我护照……支付宝可以吗？' },
            {
              speaker: '售票员',
              text: '好，我扫你付款码。（“哔”的一声，付款完成。工作人员给票。）',
            },
            { speaker: '乘客', text: '好，谢谢。' },
      ],
        },
      ],
      blanks: {
        b1: { id: 'b1', kind: 'given', answer: 'A', bank: 'w1' },
        b2: { id: 'b2', kind: 'choose', answer: 'C', bank: 'w1' },
        b3: { id: 'b3', kind: 'choose', answer: 'D', bank: 'w1' },
        b4: { id: 'b4', kind: 'choose', answer: 'E', bank: 'w1' },
        b5: { id: 'b5', kind: 'choose', answer: 'B', bank: 'w1' },
      },
      banks: [
        {
          id: 'w1',
          items: ['A', 'B', 'C', 'D', 'E'],
          optionLabels: { A: '那', B: '那就', C: '要不', D: '我看一下', E: '等一下' },
          allowReuse: false,
          choicesInDialog: true,
        },
      ],
      answerKeyRaw: '② C; ③ D; ④ E; ⑤ B。',
    },
    {
      id: 'tblt-hsk4.u06.C.t5',
      number: '➎',
      type: 'reading',
      sourcePage: 16,
      instructions: '学习对话中一些有用的句型和表达方法。',
      // The workbook's *Focus on Form* page: three usage notes, each an explanation followed by
      // the example exchanges it is drawn from. The explanation is instructional prose and gets
      // a machine translation underneath, so `**…**` marks only the phrase the print sets larger.
      // The examples are the language being taught — tokenized, never translated (SPEC-095
      // § A usage note prints its examples untranslated).
      body: [
        {
          kind: 'patternNotes',
          id: 't5-patterns',
          items: [
            {
              text: '（1）在根据新的情况做出判断的时候，可以用**那/就/那就……吧**：',
              examples: [
                { speaker: '售票员', text: '这班车没有商务座了，下班车有。' },
                { speaker: '乘客', text: '那就下班车吧。' },
                { speaker: '售票员', text: '2点10分的票卖完了。下一班是3:15的还有票。' },
                { speaker: '乘客', text: '那3点15的。' },
              ],
            },
            {
              text: '（2）给对方提出建议，可以用**要不**：',
              examples: [
                { speaker: '售票员', text: '你要不买3点13的吧，这班车快一点。' },
                {
                  speaker: '售票员',
                  text: '3点13的车没有商务座了。你要不一等座吧，还便宜一些。',
                },
              ],
            },
            {
              text:
                '（3）在调查信息、需要对方等待时，可以说**等一下**、**我看看**、**我看一下**：',
              examples: [
                { speaker: '乘客', text: '车票多少钱？' },
                { speaker: '售票员', text: '我看一下……2点56商务座503。' },
                { speaker: '乘客', text: '时间来不及了，有晚一点的车吗？' },
                { speaker: '售票员', text: '等一下我看看。' },
              ],
            },
          ],
        },
      ],
      // Nothing to answer — it is a page to read, so the shell's read-only rule gives it
      // Mark as complete.
    },
    {
      id: 'tblt-hsk4.u06.C.t6',
      number: '➏',
      type: 'reading',
      sourcePage: 16,
      instructions: '再分析一遍对话的文本，在文本中标出以下部分：',
      // The exercise is the tagging. The six parts print first as the reference, then ➍'s
      // dialogue is cut into six consecutive runs, each with its own dropdown. The runs are
      // ➍'s transcript with its cloze blanks filled in, so the correct tag follows from the
      // dialogue and no printed key line is needed.
      body: [
        {
          kind: 'sectionMatch',
          id: 't6-sections',
          parts: [
            { text: '向售票员提出要求' },
            { text: '售票员给出不同车次的选项' },
            {
              text: '乘客根据情况做出决定：',
              lines: [
                '➡ 接受售票员的建议（“行”），然后继续至 ④，或者',
                '➡ 问更多问题（“价格一样吗”）或提出更别的要求（“有晚一点的吗”，“有卧铺吗”），然后返回②。',
              ],
            },
            { text: '售票员跟乘客确认车次、座位和价格' },
            { text: '乘客提交证件（身份证或护照）' },
            { text: '确认支付方式，完成支付' },
          ],
          sections: [
            {
              blankId: 'b1',
              lines: [
                { speaker: '乘客', text: '你好，买一张去上海的商务票。' },
                { speaker: '售票员', text: '今天的吗？' },
                { speaker: '乘客', text: '今天，尽快的。' },
              ],
            },
            {
              blankId: 'b2',
              lines: [
                {
                  speaker: '售票员',
                  text:
                    '最近到上海的是下午2点29的。但是这班车没有商务座，只有一等座。' +
                    '下一班2点56的这班车有商务座。',
                },
              ],
            },
            {
              blankId: 'b3',
              lines: [
                { speaker: '乘客', text: '可以。那2点56的。' },
                {
                  speaker: '售票员',
                  text:
                    '2点56的，好的……你要不买那个吧，买3点13的吧，' +
                    '这班车快一点，比那一趟2点56的车早一点到。',
                },
                { speaker: '乘客', text: '价格一样吗？' },
                {
                  speaker: '售票员',
                  text:
                    '价格啊，我看一下啊……2点56商务座503。等一下我看看这趟车，还有没有商务座……' +
                    '没有商务座了，3点13的没有商务座了。那就2点56的这班车，可以有商务座。',
                },
                { speaker: '乘客', text: '行。' },
              ],
            },
            {
              blankId: 'b4',
              lines: [
                {
                  speaker: '售票员',
                  text:
                    '好的。那就给你买今天下午2点56这一班，扬州东站到上海站的，' +
                    '一张商务座，票价503，行吗？',
                },
                { speaker: '乘客', text: '行。' },
              ],
            },
            {
              blankId: 'b5',
              lines: [
                { speaker: '售票员', text: '身份证。' },
                { speaker: '乘客', text: '（拿出护照）这是我护照……支付宝可以吗？' },
              ],
            },
            {
              blankId: 'b6',
              lines: [
                {
                  speaker: '售票员',
                  text: '好，我扫你付款码。（“哔”的一声，付款完成。工作人员给票。）',
                },
                { speaker: '乘客', text: '好，谢谢。' },
              ],
            },
          ],
          thinking: '想一想：在对话的 ① ～ ⑥ 这几个部分，乘客和工作人员是怎么表达自己的意思的？',
        },
      ],
      blanks: {
        // One tag per run, answered with a part's circled numeral. The parts are the stimulus's
        // own options, so these choose blanks name no bank.
        b1: { id: 'b1', kind: 'choose', answer: '①' },
        b2: { id: 'b2', kind: 'choose', answer: '②' },
        b3: { id: 'b3', kind: 'choose', answer: '③' },
        b4: { id: 'b4', kind: 'choose', answer: '④' },
        b5: { id: 'b5', kind: 'choose', answer: '⑤' },
        b6: { id: 'b6', kind: 'choose', answer: '⑥' },
      },
    },
    {
      id: 'tblt-hsk4.u06.C.t7',
      number: '➐',
      type: 'conversation',
      sourcePage: 17,
      instructions: '练习买高铁票的对话。首先，想一下你的订票要求：',
      // The workbook pairs two students; here the AI takes the partner's seat, so the task opens
      // two AI Chat conversations (SPEC-115) instead of a pairing. Each chat's conversation id is
      // stored in a `chat` blank, which is what makes the button read Resume after closing the
      // panel (ADR-0056). Nothing here is graded.
      body: [
        {
          kind: 'roleplay',
          id: 't7-roleplay',
          instructions: '现在，按照Task ➏ 分析出的 ① ～ ⑥ 这几个部分，用AI练习购买车票。',
          requirements: [
            {
              prompt: '你现在在哪里',
              hint: '（比如，你去中国时，会在哪里下飞机？）',
              blankId: 'b1',
            },
            { prompt: '你想去哪里', hint: '（参考你在 A课 ➊ 写下的内容）', blankId: 'b2' },
            {
              prompt: '你希望怎样的座位',
              hint: '（二等，一等，商务，软卧，硬卧）',
              blankId: 'b3',
            },
          ],
          chats: [
            {
              id: '1',
              label: '你是乘客，AI是售票员',
              studentRole: '乘客',
              aiRole: '售票员',
              blankId: 'b4',
            },
            {
              id: '2',
              label: '你是售票员，AI是乘客',
              studentRole: '售票员',
              aiRole: '乘客',
              blankId: 'b5',
            },
          ],
          note: '如果你扮演售票员，你应该先去12306网站或APP查找车次，然后给乘客提供正确的信息。',
        },
      ],
      blanks: {
        // The student's own scene: recorded, never scored.
        b1: { id: 'b1', kind: 'free', answer: '' },
        b2: { id: 'b2', kind: 'free', answer: '' },
        b3: { id: 'b3', kind: 'free', answer: '' },
        // The conversations' ids: written by Start Chat, read back by Resume Chat.
        b4: { id: 'b4', kind: 'chat', answer: '' },
        b5: { id: 'b5', kind: 'chat', answer: '' },
      },
    },
  ],
};
