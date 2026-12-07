import copy
from datetime import datetime

import numpy as np
import torch
from sklearn.model_selection import train_test_split
from torch import nn, optim
from torch.utils.data import DataLoader, Subset
from torchvision import datasets, models, transforms

# ==========================================
# 1. إعداد المحرك (Apple Silicon - MPS)
# ==========================================
device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
print(f"🚀 جاري التدريب العنيف باستخدام محرك أبل: {device}")

# ==========================================
# 2. المسارات (Paths)
# ==========================================
data_dir = '/Users/mohammedalshourati/Downloads/dataset/gaussian_filtered_images/gaussian_filtered_images'

# ==========================================
# 3. التحويلات (Augmentation & Image Processing)
# ==========================================
# دقة 1024x1024 لاصطياد الأوعية الدموية المجهرية
train_transforms = transforms.Compose([
    transforms.Resize((1024, 1024)),
    transforms.RandomRotation(360),
    transforms.RandomHorizontalFlip(),
    transforms.RandomVerticalFlip(),
    transforms.ColorJitter(brightness=0.1, contrast=0.1, saturation=0.1),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

# بيانات الاختبار يجب أن تكون خام (بدون تلاعب) للتأكد من الفهم الحقيقي
val_transforms = transforms.Compose([
    transforms.Resize((1024, 1024)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

# ==========================================
# 4. تقسيم البيانات الذكي (Stratified Train/Val Split)
# ==========================================
# نقوم بتحميل البيانات مرتين (مرة مع Augmentation للتدريب، ومرة بدون للاختبار)
full_dataset_train = datasets.ImageFolder(data_dir, transform=train_transforms)
full_dataset_val = datasets.ImageFolder(data_dir, transform=val_transforms)

# استخراج كود كل صورة لتوزيعها بشكل عادل (Stratification)
targets = full_dataset_train.targets

# تقسيم: 80% تدريب (Train) و 20% اختبار (Val)
train_idx, val_idx = train_test_split(
    np.arange(len(targets)),
    test_size=0.2,
    stratify=targets,
    random_state=42 # لضمان نفس التقسيم في كل مرة
)

train_dataset = Subset(full_dataset_train, train_idx)
val_dataset = Subset(full_dataset_val, val_idx)

# حجم الدفعة (Batch Size = 4) لحماية رام الماك الـ 16 جيجا من الانهيار
batch_size = 4
dataloaders = {
    'train': DataLoader(train_dataset, batch_size=batch_size, shuffle=True, num_workers=0),
    'val': DataLoader(val_dataset, batch_size=batch_size, shuffle=False, num_workers=0)
}

dataset_sizes = {'train': len(train_dataset), 'val': len(val_dataset)}
print(f"📁 التقسيم الذكي اكتمل: {dataset_sizes['train']} للتدريب، {dataset_sizes['val']} للاختبار الدقيق.")

# ==========================================
# 5. بناء وحش الذكاء الاصطناعي (EfficientNet-B0)
# ==========================================
model = models.efficientnet_b0(weights='IMAGENET1K_V1')

# تعديل الطبقة الأخيرة لتلائم 5 أمراض شبكية
num_ftrs = model.classifier[1].in_features
model.classifier[1] = nn.Linear(num_ftrs, 5) 
model = model.to(device)

# ==========================================
# 6. حل مشكلة انحياز البيانات (Class Imbalance)
# ==========================================
# عدد الصور: 
# No_DR: 1805 | Moderate: 999 | Mild: 370 | Proliferate: 295 | Severe: 193
# القاعدة الرياضية لوزن العدالة = (مجموع الصور) / (عدد الكلاسات * عدد صور الكلاس)
class_weights = torch.tensor([
    3662 / (5 * 370),    # Mild
    3662 / (5 * 999),    # Moderate
    3662 / (5 * 1805),   # No_DR (الأقل وزناً لأنه الأكثر تواجداً)
    3662 / (5 * 295),    # Proliferate_DR (وزن عالي جداً)
    3662 / (5 * 193),    # Severe (أعلى وزن)
]).to(device)

criterion = nn.CrossEntropyLoss(weight=class_weights)
print("⚖️ تم تفعيل أوزان العدالة الطبية لإجبار الموديل على دراسة الحالات النادرة.")

# ==========================================
# 7. إعدادات التدريب (أقصى دقة طبية - فك التجميد بالكامل)
# ==========================================
# سرعة تعلم بطيئة جداً (1e-5) لأننا ندرب الموديل بالكامل ولا نريد تدمير أوزانه الذكية
optimizer = optim.AdamW(model.parameters(), lr=1e-5, weight_decay=1e-2)

# تخفيض السرعة إذا استعصى التعلم
scheduler = optim.lr_scheduler.ReduceLROnPlateau(optimizer, mode='max', factor=0.5, patience=2, verbose=True)

num_epochs = 25
early_stop_patience = 5

# ==========================================
# 8. غرفة العمليات (Training Loop)
# ==========================================
best_model_wts = copy.deepcopy(model.state_dict())
best_acc = 0.0
patience_counter = 0

print(f"⏳ العمليات تبدأ الآن لـ {num_epochs} دورة كحد أقصى...")

for epoch in range(num_epochs):
    print(f'\nEpoch {epoch+1}/{num_epochs}')
    print('-' * 10)

    for phase in ['train', 'val']:
        if phase == 'train':
            model.train()
        else:
            model.eval()

        running_loss = 0.0
        running_corrects = 0

        for inputs, labels in dataloaders[phase]:
            inputs, labels = inputs.to(device), labels.to(device)
            optimizer.zero_grad()

            with torch.set_grad_enabled(phase == 'train'):
                outputs = model(inputs)
                _, preds = torch.max(outputs, 1)
                loss = criterion(outputs, labels)

                if phase == 'train':
                    loss.backward()
                    optimizer.step()

            running_loss += loss.item() * inputs.size(0)
            running_corrects += torch.sum(preds == labels.data)

        epoch_loss = running_loss / dataset_sizes[phase]
        epoch_acc = running_corrects.float() / dataset_sizes[phase]

        print(f'{phase.capitalize()} Loss: {epoch_loss:.4f} Acc: {epoch_acc:.4f}')

        if phase == 'val':
            scheduler.step(epoch_acc)
            if epoch_acc > best_acc:
                best_acc = epoch_acc
                best_model_wts = copy.deepcopy(model.state_dict())
                patience_counter = 0 
                print(f"🌟 إنجاز جديد! أفضل دقة اختبار: {best_acc:.4f}")
            else:
                patience_counter += 1
                
    if patience_counter >= early_stop_patience:
        print(f"\n🛑 توقف تكتيكي (Early Stopping)! الموديل وصل لحده الأقصى ولم يتحسن لـ {early_stop_patience} دورات.")
        break

# ==========================================
# 9. الإخراج النهائي
# ==========================================
print(f'\n🎉 اكتملت المهمة! أقصى دقة طبية تم تسجيلها: {best_acc:.4f}')
model.load_state_dict(best_model_wts)

timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
save_path = f'/Users/mohammedalshourati/Downloads/CardioVisionAI-Project/attached_assets/final_model_b0_mps_{timestamp}.pth'

torch.save(model.state_dict(), save_path)
print(f"✅ تم سحب الأوزان وحفظ الموديل النهائي في مشروعك مباشرة: \n{save_path}")
