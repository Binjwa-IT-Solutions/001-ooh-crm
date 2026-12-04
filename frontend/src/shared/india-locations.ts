/**
 * Indian states / union territories and their main cities, for pickers.
 * The city lists cover district HQs and larger towns, not every place — city
 * pickers built on this must also accept a typed-in name.
 */
export const INDIAN_STATE_CITIES: Record<string, readonly string[]> = {
  'Andhra Pradesh': [
    'Visakhapatnam', 'Vijayawada', 'Guntur', 'Nellore', 'Kurnool', 'Rajahmundry', 'Tirupati', 'Kakinada',
    'Kadapa', 'Anantapur', 'Eluru', 'Ongole', 'Vizianagaram', 'Srikakulam', 'Chittoor', 'Machilipatnam',
    'Tenali', 'Proddatur', 'Hindupur', 'Bhimavaram', 'Amaravati', 'Nandyal', 'Adoni', 'Madanapalle',
  ],
  'Arunachal Pradesh': [
    'Itanagar', 'Naharlagun', 'Pasighat', 'Tawang', 'Ziro', 'Bomdila', 'Tezu', 'Along', 'Roing', 'Namsai',
    'Khonsa', 'Daporijo', 'Seppa',
  ],
  Assam: [
    'Guwahati', 'Dibrugarh', 'Silchar', 'Jorhat', 'Nagaon', 'Tinsukia', 'Tezpur', 'Bongaigaon', 'Dhubri',
    'Diphu', 'Karimganj', 'Sivasagar', 'Goalpara', 'Barpeta', 'North Lakhimpur', 'Golaghat', 'Kokrajhar',
    'Hailakandi', 'Mangaldoi', 'Nalbari',
  ],
  Bihar: [
    'Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Darbhanga', 'Purnia', 'Arrah', 'Begusarai', 'Katihar',
    'Munger', 'Chhapra', 'Saharsa', 'Hajipur', 'Sasaram', 'Dehri', 'Bettiah', 'Motihari', 'Siwan', 'Bihar Sharif',
    'Buxar', 'Kishanganj', 'Jehanabad', 'Aurangabad', 'Nawada', 'Samastipur', 'Madhubani', 'Sitamarhi',
  ],
  Chhattisgarh: [
    'Raipur', 'Bhilai', 'Durg', 'Bilaspur', 'Korba', 'Rajnandgaon', 'Raigarh', 'Jagdalpur', 'Ambikapur',
    'Dhamtari', 'Mahasamund', 'Kanker', 'Janjgir', 'Kawardha', 'Bemetara', 'Balod', 'Mungeli', 'Dantewada',
  ],
  Goa: ['Panaji', 'Margao', 'Vasco da Gama', 'Mapusa', 'Ponda', 'Bicholim', 'Curchorem', 'Calangute', 'Canacona', 'Quepem'],
  Gujarat: [
    'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Bhavnagar', 'Jamnagar', 'Gandhinagar', 'Junagadh', 'Anand',
    'Navsari', 'Morbi', 'Nadiad', 'Surendranagar', 'Bharuch', 'Mehsana', 'Bhuj', 'Porbandar', 'Palanpur',
    'Valsad', 'Vapi', 'Gondal', 'Veraval', 'Godhra', 'Patan', 'Dahod', 'Botad', 'Amreli', 'Deesa', 'Ankleshwar',
  ],
  Haryana: [
    'Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Yamunanagar', 'Rohtak', 'Hisar', 'Karnal', 'Sonipat',
    'Panchkula', 'Bhiwani', 'Sirsa', 'Bahadurgarh', 'Jind', 'Thanesar', 'Kaithal', 'Rewari', 'Palwal',
    'Kurukshetra', 'Fatehabad', 'Jhajjar', 'Narnaul', 'Nuh', 'Charkhi Dadri',
  ],
  'Himachal Pradesh': [
    'Shimla', 'Dharamshala', 'Solan', 'Mandi', 'Kullu', 'Manali', 'Hamirpur', 'Una', 'Bilaspur', 'Chamba',
    'Nahan', 'Palampur', 'Kangra', 'Baddi', 'Keylong', 'Reckong Peo',
  ],
  Jharkhand: [
    'Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro Steel City', 'Deoghar', 'Hazaribagh', 'Giridih', 'Ramgarh',
    'Phusro', 'Medininagar', 'Chaibasa', 'Dumka', 'Sahibganj', 'Godda', 'Chatra', 'Gumla', 'Lohardaga', 'Koderma',
  ],
  Karnataka: [
    'Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi', 'Dharwad', 'Belagavi', 'Kalaburagi', 'Davanagere', 'Ballari',
    'Vijayapura', 'Shivamogga', 'Tumakuru', 'Raichur', 'Bidar', 'Udupi', 'Hassan', 'Mandya', 'Chitradurga',
    'Kolar', 'Chikkamagaluru', 'Gadag', 'Bagalkot', 'Hosapete', 'Karwar', 'Chikkaballapur', 'Ramanagara',
    'Madikeri', 'Koppal', 'Yadgir', 'Chamarajanagar', 'Haveri',
  ],
  Kerala: [
    'Thiruvananthapuram', 'Kochi', 'Kozhikode', 'Thrissur', 'Kollam', 'Kannur', 'Alappuzha', 'Palakkad',
    'Kottayam', 'Malappuram', 'Kasaragod', 'Pathanamthitta', 'Idukki', 'Kalpetta', 'Thalassery', 'Ponnani',
    'Vatakara', 'Kanhangad', 'Payyannur', 'Kayamkulam', 'Guruvayur',
  ],
  'Madhya Pradesh': [
    'Indore', 'Bhopal', 'Jabalpur', 'Gwalior', 'Ujjain', 'Sagar', 'Dewas', 'Satna', 'Ratlam', 'Rewa',
    'Murwara (Katni)', 'Singrauli', 'Burhanpur', 'Khandwa', 'Bhind', 'Chhindwara', 'Guna', 'Shivpuri', 'Vidisha',
    'Chhatarpur', 'Damoh', 'Mandsaur', 'Khargone', 'Neemuch', 'Pithampur', 'Hoshangabad (Narmadapuram)', 'Itarsi',
    'Sehore', 'Betul', 'Seoni', 'Datia', 'Nagda', 'Dhar', 'Morena', 'Tikamgarh', 'Shahdol', 'Balaghat', 'Mandla',
    'Rajgarh', 'Shajapur', 'Barwani', 'Jhabua', 'Alirajpur', 'Harda', 'Raisen', 'Ashoknagar', 'Sidhi', 'Umaria',
    'Anuppur', 'Dindori', 'Panna', 'Niwari', 'Agar Malwa', 'Sheopur', 'Mhow', 'Maheshwar', 'Omkareshwar',
  ],
  Maharashtra: [
    'Mumbai', 'Pune', 'Nagpur', 'Thane', 'Nashik', 'Chhatrapati Sambhajinagar (Aurangabad)', 'Solapur',
    'Navi Mumbai', 'Kalyan', 'Vasai-Virar', 'Pimpri-Chinchwad', 'Amravati', 'Kolhapur', 'Sangli', 'Malegaon',
    'Jalgaon', 'Akola', 'Latur', 'Dhule', 'Ahilyanagar (Ahmednagar)', 'Chandrapur', 'Parbhani', 'Ichalkaranji',
    'Jalna', 'Bhiwandi', 'Panvel', 'Satara', 'Beed', 'Yavatmal', 'Nanded', 'Wardha', 'Gondia', 'Ratnagiri',
    'Osmanabad (Dharashiv)', 'Nandurbar', 'Hingoli', 'Washim', 'Buldhana', 'Bhandara', 'Gadchiroli', 'Alibag',
    'Sindhudurg', 'Lonavala', 'Shirdi',
  ],
  Manipur: ['Imphal', 'Thoubal', 'Bishnupur', 'Churachandpur', 'Kakching', 'Ukhrul', 'Senapati', 'Tamenglong', 'Chandel', 'Jiribam'],
  Meghalaya: ['Shillong', 'Tura', 'Jowai', 'Nongstoin', 'Williamnagar', 'Baghmara', 'Nongpoh', 'Resubelpara', 'Cherrapunji'],
  Mizoram: ['Aizawl', 'Lunglei', 'Champhai', 'Serchhip', 'Kolasib', 'Lawngtlai', 'Saiha', 'Mamit'],
  Nagaland: ['Kohima', 'Dimapur', 'Mokokchung', 'Tuensang', 'Wokha', 'Zunheboto', 'Mon', 'Phek', 'Kiphire', 'Longleng'],
  Odisha: [
    'Bhubaneswar', 'Cuttack', 'Rourkela', 'Berhampur', 'Sambalpur', 'Puri', 'Balasore', 'Bhadrak', 'Baripada',
    'Jharsuguda', 'Jeypore', 'Bargarh', 'Angul', 'Dhenkanal', 'Kendrapara', 'Jajpur', 'Paradip', 'Rayagada',
    'Koraput', 'Bolangir', 'Bhawanipatna', 'Keonjhar', 'Sundargarh', 'Phulbani',
  ],
  Punjab: [
    'Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala', 'Bathinda', 'Mohali (SAS Nagar)', 'Hoshiarpur', 'Pathankot',
    'Moga', 'Abohar', 'Malerkotla', 'Khanna', 'Phagwara', 'Muktsar', 'Barnala', 'Rajpura', 'Firozpur',
    'Kapurthala', 'Sangrur', 'Faridkot', 'Gurdaspur', 'Fazilka', 'Mansa', 'Rupnagar', 'Tarn Taran', 'Nawanshahr',
  ],
  Rajasthan: [
    'Jaipur', 'Jodhpur', 'Kota', 'Bikaner', 'Ajmer', 'Udaipur', 'Bhilwara', 'Alwar', 'Bharatpur', 'Sikar',
    'Pali', 'Sri Ganganagar', 'Tonk', 'Kishangarh', 'Beawar', 'Hanumangarh', 'Dholpur', 'Gangapur City',
    'Sawai Madhopur', 'Churu', 'Jhunjhunu', 'Barmer', 'Jaisalmer', 'Nagaur', 'Chittorgarh', 'Banswara',
    'Dungarpur', 'Jhalawar', 'Bundi', 'Baran', 'Karauli', 'Dausa', 'Rajsamand', 'Pratapgarh', 'Sirohi',
    'Jalore', 'Mount Abu', 'Pushkar', 'Neemrana', 'Bhiwadi',
  ],
  Sikkim: ['Gangtok', 'Namchi', 'Gyalshing', 'Mangan', 'Rangpo', 'Singtam', 'Jorethang', 'Pakyong', 'Soreng'],
  'Tamil Nadu': [
    'Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli', 'Tiruppur', 'Vellore',
    'Erode', 'Thoothukudi', 'Dindigul', 'Thanjavur', 'Ranipet', 'Sivakasi', 'Karur', 'Udhagamandalam (Ooty)',
    'Hosur', 'Nagercoil', 'Kanchipuram', 'Kumbakonam', 'Cuddalore', 'Tiruvannamalai', 'Pollachi', 'Rajapalayam',
    'Pudukkottai', 'Namakkal', 'Krishnagiri', 'Dharmapuri', 'Villupuram', 'Nagapattinam', 'Karaikudi',
    'Ramanathapuram', 'Virudhunagar', 'Theni', 'Ariyalur', 'Perambalur', 'Chengalpattu', 'Tiruvallur',
    'Kallakurichi', 'Tenkasi', 'Mayiladuthurai',
  ],
  Telangana: [
    'Hyderabad', 'Warangal', 'Nizamabad', 'Karimnagar', 'Khammam', 'Ramagundam', 'Mahbubnagar', 'Nalgonda',
    'Adilabad', 'Suryapet', 'Miryalaguda', 'Siddipet', 'Mancherial', 'Jagtial', 'Kothagudem', 'Secunderabad',
    'Sangareddy', 'Medak', 'Kamareddy', 'Wanaparthy', 'Nirmal', 'Vikarabad', 'Bhongir', 'Jangaon',
  ],
  Tripura: ['Agartala', 'Udaipur', 'Dharmanagar', 'Kailashahar', 'Belonia', 'Ambassa', 'Khowai', 'Teliamura', 'Sabroom'],
  'Uttar Pradesh': [
    'Lucknow', 'Kanpur', 'Ghaziabad', 'Agra', 'Varanasi', 'Meerut', 'Prayagraj', 'Bareilly', 'Aligarh',
    'Moradabad', 'Saharanpur', 'Gorakhpur', 'Noida', 'Greater Noida', 'Firozabad', 'Jhansi', 'Muzaffarnagar',
    'Mathura', 'Ayodhya', 'Rampur', 'Shahjahanpur', 'Farrukhabad', 'Mau', 'Hapur', 'Etawah', 'Mirzapur',
    'Bulandshahr', 'Sambhal', 'Amroha', 'Hardoi', 'Fatehpur', 'Raebareli', 'Orai', 'Sitapur', 'Bahraich',
    'Modinagar', 'Unnao', 'Jaunpur', 'Lakhimpur', 'Hathras', 'Banda', 'Pilibhit', 'Barabanki', 'Basti',
    'Azamgarh', 'Ballia', 'Gonda', 'Sultanpur', 'Deoria', 'Etah', 'Mainpuri', 'Lalitpur', 'Chitrakoot',
    'Kushinagar', 'Vrindavan',
  ],
  Uttarakhand: [
    'Dehradun', 'Haridwar', 'Roorkee', 'Haldwani', 'Rudrapur', 'Kashipur', 'Rishikesh', 'Nainital', 'Almora',
    'Pithoragarh', 'Mussoorie', 'Kotdwar', 'Ramnagar', 'Pauri', 'Tehri', 'Bageshwar', 'Champawat', 'Uttarkashi',
    'Gopeshwar', 'Rudraprayag',
  ],
  'West Bengal': [
    'Kolkata', 'Howrah', 'Durgapur', 'Asansol', 'Siliguri', 'Bardhaman', 'Malda', 'Baharampur', 'Habra',
    'Kharagpur', 'Shantipur', 'Dankuni', 'Dhulian', 'Ranaghat', 'Haldia', 'Raiganj', 'Krishnanagar', 'Nabadwip',
    'Medinipur', 'Jalpaiguri', 'Balurghat', 'Bankura', 'Purulia', 'Darjeeling', 'Cooch Behar', 'Alipurduar',
    'Barasat', 'Bidhannagar', 'Tamluk', 'Bolpur', 'Kalimpong', 'Suri',
  ],
  'Andaman and Nicobar Islands': ['Port Blair', 'Car Nicobar', 'Mayabunder', 'Diglipur', 'Rangat', 'Havelock Island'],
  Chandigarh: ['Chandigarh'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Diu', 'Silvassa'],
  Delhi: [
    'New Delhi', 'Delhi', 'Dwarka', 'Rohini', 'Saket', 'Karol Bag', 'Connaught Place', 'Lajpat Nagar',
    'Janakpuri', 'Pitampura', 'Laxmi Nagar', 'Shahdara', 'Narela', 'Najafgarh', 'Okhla', 'Mayur Vihar',
  ],
  'Jammu and Kashmir': [
    'Srinagar', 'Jammu', 'Anantnag', 'Baramulla', 'Sopore', 'Kathua', 'Udhampur', 'Pulwama', 'Kupwara', 'Rajouri',
    'Poonch', 'Doda', 'Kishtwar', 'Ganderbal', 'Budgam', 'Shopian', 'Kulgam', 'Bandipora', 'Samba', 'Reasi',
    'Ramban', 'Katra',
  ],
  Ladakh: ['Leh', 'Kargil'],
  Lakshadweep: ['Kavaratti', 'Agatti', 'Minicoy', 'Amini', 'Andrott'],
  Puducherry: ['Puducherry', 'Karaikal', 'Mahe', 'Yanam'],
};

/** All 28 states and 8 union territories, A–Z. */
export const INDIAN_STATES: readonly string[] = Object.keys(INDIAN_STATE_CITIES).sort((a, b) => a.localeCompare(b));

/** Main cities of a state (empty when the state is unknown). */
export function citiesOfState(state: string | null | undefined): readonly string[] {
  if (!state) return [];
  const key = INDIAN_STATES.find((s) => s.toLowerCase() === state.trim().toLowerCase());
  return key ? [...INDIAN_STATE_CITIES[key]].sort((a, b) => a.localeCompare(b)) : [];
}
